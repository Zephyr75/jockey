package app

// Messages between sister tasks. A message is a file an agent writes in its
// run directory's messages folder, with a front matter saying which
// repository it is for ("to:") and, when the work has several steps there,
// which step of the work ("step:"). The chat shows it as a card; queuing it
// adds it to that task's Queue (its notes), like a comment. When the family
// has no task there yet, the same card creates that sister task first: any
// task may ask for another repository, at any step of the work.

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"time"

	"jockey/internal/artifacts"
	"jockey/internal/store"
)

// messagesDir is the folder of a run directory where agents write messages.
const messagesDir = "messages"

// link makes two tasks sisters, both ways.
func (a *App) link(x, y string) error {
	if err := a.linkSister(x, y); err != nil {
		return err
	}
	return a.linkSister(y, x)
}

// bigSister is the task that started the work of t's family: it closes the
// issue, holds the family's todos, and archives the family.
func (a *App) bigSister(t store.Task) store.Task {
	if !t.Sister {
		return t
	}
	for _, x := range a.sisters(t.ID) {
		if !x.Sister {
			return x
		}
	}
	return t
}

// createSister creates a sister task of from's family in a project, at a step
// of the work: same issue, its own worktree, the message as what its part
// does. It starts nothing: the message waits in its Queue.
func (a *App) createSister(from store.Task, projectID string, step int, text string) (store.Task, error) {
	big := a.bigSister(from)
	desc := fmt.Sprintf("Sister task: the %s part of the work %s started (%s, run folder %s), step %d of the work.\n\n%s\n\n"+
		"Every plan and message is in the run folders of the sister tasks, which each step's system prompt lists.",
		a.projectNameOf(projectID), a.projectOf(big).Name, big.Title, a.runDir(a.projectOf(big), big), max(step, 1), strings.TrimSpace(text))
	sv, err := a.createTask(projectID, from.Issue, a.issueRepo(from), desc, "", from.Issue, false, nil)
	if err != nil {
		return store.Task{}, err
	}
	raw, _ := json.Marshal(sisterInfo{Step: max(step, 1)})
	if err := a.db.Set(sisterInfoKey(sv.ID), string(raw)); err != nil {
		return store.Task{}, err
	}
	if err := a.updateTask(sv.ID, func(x *store.Task) error { x.Sister = true; return nil }); err != nil {
		return store.Task{}, err
	}
	for _, x := range append([]store.Task{from}, a.sisters(from.ID)...) {
		if x.ID != sv.ID {
			if err := a.link(sv.ID, x.ID); err != nil {
				return store.Task{}, err
			}
		}
	}
	return a.db.Task(sv.ID)
}

func (a *App) projectNameOf(id string) string {
	if p, ok := a.settings.Project(id); ok {
		return p.Name
	}
	return id
}

// Message is a message an agent wrote, as its card shows it.
type Message struct {
	File     string `json:"file"`     // its path
	To       string `json:"to"`       // the repository, as the agent wrote it
	ToName   string `json:"toName"`   // the repository's project name
	ToTask   string `json:"toTask"`   // the task it goes to; "" while Create says it does not exist yet
	Create   bool   `json:"create"`   // queuing it creates that sister task first
	Project  string `json:"project"`  // the project of the sister task to create
	Step     int    `json:"step"`     // the step of the work it is for: of the task it goes to, or of the one to create
	Steps    bool   `json:"steps"`    // the work has (or will have) several steps: names carry their step
	Text     string `json:"text"`     // what it says
	State    string `json:"state"`    // "", queued or dismissed
	QueuedTo string `json:"queuedTo"` // the task whose Queue it went to
	Problem  string `json:"problem"`  // why it cannot be queued
}

// messageState is what became of a message, kept by its file's name.
type messageState struct {
	State string `json:"state"`
	To    string `json:"to"`
}

func messagesKey(taskID string) string { return "messages:" + taskID }

func (a *App) messageStates(taskID string) map[string]messageState {
	m := map[string]messageState{}
	if v, _ := a.db.Get(messagesKey(taskID)); v != "" {
		_ = json.Unmarshal([]byte(v), &m)
	}
	return m
}

func (a *App) setMessageState(taskID, name string, st messageState) error {
	m := a.messageStates(taskID)
	if st.State == "" {
		delete(m, name)
	} else {
		m[name] = st
	}
	v := ""
	if len(m) > 0 {
		b, _ := json.Marshal(m)
		v = string(b)
	}
	return a.db.Set(messagesKey(taskID), v)
}

// messageFile is the path of a message of the task: a file of its messages
// folder, by its name or its path.
func (a *App) messageFile(t store.Task, file string) (string, error) {
	dir := filepath.Join(a.runDir(a.projectOf(t), t), messagesDir)
	name := filepath.Base(file)
	if name == "." || name == string(filepath.Separator) || !strings.HasSuffix(strings.ToLower(name), ".md") {
		return "", fmt.Errorf("%s is not a message", file)
	}
	if filepath.IsAbs(file) && filepath.Clean(filepath.Dir(expandHome(file))) != filepath.Clean(dir) {
		return "", fmt.Errorf("%s is not in the task's messages folder", file)
	}
	return filepath.Join(dir, name), nil
}

// readMessage reads a message file of the task and says where it goes.
func (a *App) readMessage(t store.Task, file string) (Message, error) {
	path, err := a.messageFile(t, file)
	if err != nil {
		return Message{}, err
	}
	b, err := os.ReadFile(path)
	if err != nil {
		return Message{}, err
	}
	front, body := artifacts.Parse(string(b))
	m := Message{File: path, Text: strings.TrimSpace(body)}
	for _, f := range front {
		switch strings.ToLower(f.K) {
		case "to":
			m.To = strings.Trim(strings.TrimSpace(f.V), "\"'`")
		case "step":
			m.Step, _ = strconv.Atoi(strings.TrimSpace(f.V))
		}
	}
	st := a.messageStates(t.ID)[filepath.Base(path)]
	m.State, m.QueuedTo = st.State, st.To
	a.resolve(t, &m)
	return m, nil
}

// resolve says which task a message goes to: the family's task in that
// repository (at that step, when it says one), else a sister task to create
// there, at the step it says, else the sender's (the step after it, in the
// sender's own repository).
func (a *App) resolve(t store.Task, m *Message) {
	if m.To == "" {
		m.Problem = `the message says no repository it is for ("to:")`
		return
	}
	repo := filepath.Base(m.To)
	projectID, ok := a.projectFor(repo)
	m.ToName = repo
	if ok {
		m.ToName = a.projectNameOf(projectID)
	}
	sis := a.sisters(t.ID)
	var there []store.Task // the family's other tasks in that repository, by step
	for _, x := range sis {
		if ok && x.Project == projectID && (m.Step <= 0 || a.stepOf(x) == m.Step) {
			there = append(there, x)
		}
	}
	slices.SortStableFunc(there, func(x, y store.Task) int { return a.stepOf(x) - a.stepOf(y) })
	steps := map[int]bool{}
	for _, x := range append(sis, t) {
		steps[a.stepOf(x)] = true
	}
	switch {
	case len(there) > 0:
		m.ToTask, m.Step = there[0].ID, a.stepOf(there[0])
	case !ok:
		m.Problem = fmt.Sprintf("add %s in Settings > Projects first", m.ToName)
		return
	default:
		if m.Step <= 0 {
			m.Step = a.stepOf(t)
			if projectID == t.Project {
				m.Step++ // a follow-up in the sender's own repository
			}
		}
		if projectID == t.Project && m.Step == a.stepOf(t) {
			m.Problem = "the message is for this task itself"
			return
		}
		m.Create, m.Project = true, projectID
		steps[m.Step] = true
	}
	m.Steps = len(steps) > 1
}

// Messages lists the messages the task's agents wrote, oldest first.
func (a *App) Messages(taskID string) ([]Message, error) {
	t, err := a.db.Task(taskID)
	if err != nil {
		return nil, err
	}
	dir := filepath.Join(a.runDir(a.projectOf(t), t), messagesDir)
	entries, _ := os.ReadDir(dir)
	type dated struct {
		m  Message
		at time.Time
	}
	var all []dated
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(strings.ToLower(e.Name()), ".md") {
			continue
		}
		m, err := a.readMessage(t, e.Name())
		if err != nil {
			continue
		}
		info, _ := e.Info()
		all = append(all, dated{m, info.ModTime()})
	}
	slices.SortStableFunc(all, func(x, y dated) int { return x.at.Compare(y.at) })
	out := make([]Message, len(all))
	for i, d := range all {
		out[i] = d.m
	}
	return out, nil
}

// Message reads one message of the task, by its file.
func (a *App) Message(taskID, file string) (Message, error) {
	t, err := a.db.Task(taskID)
	if err != nil {
		return Message{}, err
	}
	return a.readMessage(t, file)
}

// SendMessage queues a message of the task (its text as the card has it, the
// user may have edited it) in the Queue of the task it is for, creating that
// sister task first when it does not exist yet. It returns that task's id.
func (a *App) SendMessage(taskID, file, text string, urgent bool) (string, error) {
	t, err := a.db.Task(taskID)
	if err != nil {
		return "", err
	}
	m, err := a.readMessage(t, file)
	if err != nil {
		return "", err
	}
	if m.Problem != "" {
		return "", errors.New(m.Problem)
	}
	if m.State == "queued" {
		return m.QueuedTo, nil
	}
	if text = strings.TrimSpace(text); text == "" {
		text = m.Text
	}
	var target store.Task
	if m.Create {
		target, err = a.createSister(t, m.Project, m.Step, text)
	} else {
		target, err = a.db.Task(m.ToTask)
	}
	if err != nil {
		return "", err
	}
	notes := append(a.notesOf(target.ID), Note{ID: newTodoID(), Kind: "message", Sender: t.ID, SenderName: a.projectOf(t).Name, Urgent: urgent, Text: text})
	if err := a.SetNotes(target.ID, notes); err != nil {
		return "", err
	}
	if err := a.setMessageState(t.ID, filepath.Base(m.File), messageState{State: "queued", To: target.ID}); err != nil {
		return "", err
	}
	// a new sister changes every task of the family
	for _, x := range append([]store.Task{t}, a.sisters(t.ID)...) {
		a.emitTask(x.ID)
	}
	return target.ID, nil
}

// DismissMessage sets a message aside, or back (dismiss false).
func (a *App) DismissMessage(taskID, file string, dismiss bool) error {
	t, err := a.db.Task(taskID)
	if err != nil {
		return err
	}
	path, err := a.messageFile(t, file)
	if err != nil {
		return err
	}
	st := messageState{}
	if dismiss {
		st.State = "dismissed"
	}
	if err := a.setMessageState(t.ID, filepath.Base(path), st); err != nil {
		return err
	}
	a.emitTask(t.ID)
	return nil
}

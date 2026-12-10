package app

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"

	"jockey/internal/store"
)

// Todo is one item of the user's todo lists: a task's (kept in its task
// file), or Others, for what belongs to no task (in state.json).
type Todo struct {
	ID     string `json:"id"`
	Text   string `json:"text"`
	Done   bool   `json:"done"`
	Urgent bool   `json:"urgent,omitempty"`
	Auto   bool   `json:"auto,omitempty"` // written by the Rollout agent: its next run replaces it (keeping what you ticked)
	Num    string `json:"num,omitempty"`  // the order the Rollout agent gave it: 1, 2, 3a… (not part of the text, so a renumbering keeps what you ticked)
}

// EvTodos carries the Others list when it changes.
const EvTodos = "todos:changed"

// todosKey is where a list is kept: "todos:<task id>", or "todos" for Others.
func todosKey(taskID string) string {
	if taskID == "" {
		return "todos"
	}
	return "todos:" + taskID
}

// todoMu orders the reads that fold old lists into a family's and the writes.
var todoMu sync.Mutex

// todoOwner is the task whose entry holds the list of the whole family of
// sister tasks, which share one: the task that started the work. "" is Others.
func (a *App) todoOwner(taskID string) (string, []store.Task) {
	if taskID == "" {
		return "", nil
	}
	t, err := a.db.Task(taskID)
	if err != nil {
		return taskID, nil
	}
	group := append([]store.Task{t}, a.sisters(taskID)...)
	slices.SortStableFunc(group, func(x, y store.Task) int { return strings.Compare(x.ID, y.ID) })
	for _, x := range group {
		if !x.Sister {
			return x.ID, group
		}
	}
	return group[0].ID, group
}

func (a *App) readTodos(key string) []Todo {
	ts := []Todo{}
	if v, _ := a.db.Get(key); v != "" {
		_ = json.Unmarshal([]byte(v), &ts)
	}
	return ts
}

func (a *App) writeTodos(key string, todos []Todo) error {
	v := ""
	if len(todos) > 0 {
		b, err := json.Marshal(todos)
		if err != nil {
			return err
		}
		v = string(b)
	}
	return a.db.Set(key, v)
}

// todosOf is a task's list: the family's, shared by its sister tasks. The
// lists the sisters kept of their own before they shared one are folded into
// it the first time it is read.
func (a *App) todosOf(taskID string) []Todo {
	if taskID == "" {
		return a.readTodos(todosKey(""))
	}
	todoMu.Lock()
	defer todoMu.Unlock()
	owner, group := a.todoOwner(taskID)
	ts := a.readTodos(todosKey(owner))
	changed := false
	for _, x := range group {
		if x.ID == owner {
			continue
		}
		old := a.readTodos(todosKey(x.ID))
		if len(old) == 0 {
			continue
		}
		for _, o := range old {
			if !slices.ContainsFunc(ts, func(y Todo) bool { return todoSame(y.Text, o.Text) }) {
				ts = append(ts, o)
			}
		}
		_ = a.db.Set(todosKey(x.ID), "")
		changed = true
	}
	if changed {
		_ = a.writeTodos(todosKey(owner), ts)
	}
	return ts
}

// Todos returns the Others list.
func (a *App) Todos() []Todo { return a.todosOf("") }

// SetTodos saves a task's todo list (the whole family's), or Others when
// taskID is "".
func (a *App) SetTodos(taskID string, todos []Todo) error {
	if taskID != "" {
		if _, err := a.db.Task(taskID); err != nil {
			return errors.New("no such task")
		}
	}
	if taskID == "" {
		if err := a.writeTodos(todosKey(""), todos); err != nil {
			return err
		}
		a.emit(EvTodos, a.todosOf(""))
		return nil
	}
	return a.saveFamilyTodos(taskID, func([]Todo) []Todo { return todos })
}

// saveFamilyTodos rewrites the list the task shares with its sisters, from the
// list as it is, and tells every task of the family.
func (a *App) saveFamilyTodos(taskID string, change func([]Todo) []Todo) error {
	a.todosOf(taskID) // folds the sisters' own lists in first
	todoMu.Lock()
	owner, group := a.todoOwner(taskID)
	err := a.writeTodos(todosKey(owner), change(a.readTodos(todosKey(owner))))
	todoMu.Unlock()
	if err != nil {
		return err
	}
	for _, x := range group {
		a.emitTask(x.ID)
	}
	if len(group) == 0 {
		a.emitTask(taskID)
	}
	return nil
}

func todoSame(x, y string) bool {
	return strings.EqualFold(strings.Join(strings.Fields(x), " "), strings.Join(strings.Fields(y), " "))
}

func newTodoID() string {
	b := make([]byte, 6)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

var checkLine = regexp.MustCompile(`^\s*[-*]\s+\[([ xX])\]\s+(.+?)\s*$`)
var todoNum = regexp.MustCompile(`^\**(\d{1,2}[a-z]?)[.)]\**\s+(.+)$`)

// rolloutTodos reads the todos of a Rollout report: the checklist lines
// ("- [ ] 1. text") of its "## Todos" section, in order, each with its number.
func rolloutTodos(body string) []Todo {
	var out []Todo
	in, level := false, 0
	for _, l := range strings.Split(body, "\n") {
		if h := mdHeading.FindStringSubmatch(l); h != nil {
			switch {
			case strings.EqualFold(strings.TrimSpace(h[2]), "todos"):
				in, level = true, len(h[1])
			case in && len(h[1]) <= level: // the next section; deeper headings (one per step) stay inside
				in = false
			}
			continue
		}
		if !in {
			continue
		}
		if m := checkLine.FindStringSubmatch(l); m != nil {
			td := Todo{Text: m[2], Done: m[1] != " ", Auto: true}
			if n := todoNum.FindStringSubmatch(td.Text); n != nil {
				td.Num, td.Text = n[1], strings.TrimSpace(n[2])
			}
			out = append(out, td)
		}
	}
	// The numbers are what marks them as the agent's: number them in order
	// when it gave none.
	if !slices.ContainsFunc(out, func(x Todo) bool { return x.Num != "" }) {
		for i := range out {
			out[i].Num = strconv.Itoa(i + 1)
		}
	}
	return out
}

// mergeRollout puts the Rollout agent's todos first, in its order, keeping
// the ticks, urgent flags and ids of those already there (matched by their
// text); the ones it no longer lists go; your own todos follow, untouched.
func mergeRollout(old, fresh []Todo) []Todo {
	out := make([]Todo, 0, len(old)+len(fresh))
	for _, f := range fresh {
		if i := slices.IndexFunc(old, func(o Todo) bool { return o.Auto && todoSame(o.Text, f.Text) }); i >= 0 {
			f.ID, f.Done, f.Urgent = old[i].ID, old[i].Done, old[i].Urgent
		} else {
			f.ID = newTodoID()
		}
		out = append(out, f)
	}
	for _, o := range old {
		if !o.Auto {
			out = append(out, o)
		}
	}
	return out
}

// importRollout reads the todos of a finished Rollout step into the family's
// list. Unless always, only when they changed since they were last read: a
// Rollout todo you deleted stays deleted until the report changes.
func (a *App) importRollout(t store.Task, s store.Step, always bool) {
	art, _ := a.artifactFor(s)
	if !art.Exists {
		return
	}
	fresh := rolloutTodos(art.Body)
	if len(fresh) == 0 {
		return
	}
	owner, _ := a.todoOwner(t.ID)
	key, sum := "rollout:"+owner, rolloutSum(fresh)
	if last, _ := a.db.Get(key); !always && last == sum {
		return
	}
	if a.saveFamilyTodos(t.ID, func(old []Todo) []Todo { return mergeRollout(old, fresh) }) == nil {
		_ = a.db.Set(key, sum)
	}
}

// rolloutSum fingerprints the todos of a Rollout report: their numbers and texts.
func rolloutSum(ts []Todo) string {
	h := sha256.New()
	for _, x := range ts {
		h.Write([]byte(x.Num + "\t" + x.Text + "\n"))
	}
	return hex.EncodeToString(h.Sum(nil))
}

// ReloadRollout reads the family's latest Rollout report into its todo list
// again, when its todos changed since they were last read (edited by hand, or
// by its session after the step ended). The UI calls it on selecting a task.
func (a *App) ReloadRollout(taskID string) {
	_, group := a.todoOwner(taskID)
	var last store.Step
	for _, x := range group {
		steps, _ := a.db.Steps(x.ID)
		for _, s := range steps {
			if s.Agent == rolloutID && s.Succeeded() && (last.ID == "" || s.EndedAt.After(last.EndedAt)) {
				last = s
			}
		}
	}
	if last.ID == "" {
		return
	}
	if t, err := a.db.Task(last.TaskID); err == nil {
		a.importRollout(t, last, false)
	}
}

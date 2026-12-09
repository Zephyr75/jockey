package app

// Sister tasks: the same work in several repositories, each task with its own
// worktree, plan and PR. The task that started the work (the big sister)
// plans the whole of it; any task creates another from a message (see
// messages.go). Sisters read each other's run folder to keep what they share
// consistent.

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"

	"jockey/internal/settings"
	"jockey/internal/store"
)

// SisterRef is a sister task, for the left panel's Sisters.
type SisterRef struct {
	ID      string `json:"id"`
	Project string `json:"project"` // its project's name
	Part    string `json:"part"`    // what its part of the work does, in a line
	Step    int    `json:"step"`    // its step of the work
}

var mdHeading = regexp.MustCompile(`^(#{1,6})\s+(.*?)\s*$`)
var otherRepoLine = regexp.MustCompile(`^\s*[-*]\s*\**` + "`?" + `([A-Za-z0-9._/-]+)` + "`?" + `\**\s*(?::|—|–|-)\s*(.+)$`)

var partsHeading = regexp.MustCompile(`(?mi)^#{1,6}\s*parts overview\s*$`)

// partsOverview reads the "## Parts overview" of an artifact body: one
// "- <repository>: what that part does" line per repository, by repository.
func partsOverview(body string) map[string]string {
	m := partsHeading.FindStringIndex(body)
	if m == nil {
		return nil
	}
	out := map[string]string{}
	for _, l := range strings.Split(body[m[1]:], "\n") {
		if mdHeading.MatchString(l) || strings.TrimSpace(l) == "---" {
			break
		}
		if r := otherRepoLine.FindStringSubmatch(l); r != nil {
			out[filepath.Base(r[1])] = strings.TrimSpace(r[2])
		}
	}
	return out
}

// parts says what each part of a sister group does, by lowercased repository
// name: the "Parts overview" of the plans of the task and its sisters (the
// task's own wins). plans is each task's newest plan, by task id; sig changes
// whenever one of them does.
func (a *App) parts(t store.Task, sis []store.Task) (out, plans map[string]string, sig string) {
	out, plans = map[string]string{}, map[string]string{}
	agents := a.settings.Agents()
	for _, x := range append(slices.Clone(sis), t) {
		steps, _ := a.db.Steps(x.ID)
		for _, s := range steps {
			if !agentFor(agents, s.Agent).Sisters || !s.Succeeded() {
				continue
			}
			art, _ := a.artifactFor(s)
			if !art.Exists {
				continue
			}
			for repo, line := range partsOverview(art.Body) {
				out[strings.ToLower(repo)] = line
			}
			plans[x.ID] = art.Body
			if fi, err := os.Stat(art.Path); err == nil {
				sig += fmt.Sprintf("%s@%d;", art.Path, fi.ModTime().UnixNano())
			}
		}
	}
	return out, plans, sig
}

// partsCache is what summarised keeps for a sister group.
type partsCache struct {
	Sig   string            `json:"sig"`
	Lines map[string]string `json:"lines"`
}

// summarised is Claude's overview lines for a sister group whose plans lack
// some (plans written before "Parts overview"), by lowercased repository.
// It returns the lines kept for the group, and writes them again in the
// background when the plans changed since; the group's tasks are then sent
// again. A failed run is kept too: it is retried once the plans change.
func (a *App) summarised(group []store.Task, plans map[string]string, sig string) map[string]string {
	ids := make([]string, len(group))
	for i, x := range group {
		ids[i] = x.ID
	}
	slices.Sort(ids)
	key := "parts:" + strings.Join(ids, ",")
	var c partsCache
	v, _ := a.db.Get(key)
	_ = json.Unmarshal([]byte(v), &c)
	if c.Sig == sig || a.ctx == nil {
		return c.Lines
	}
	if _, running := a.summarising.LoadOrStore(key, true); !running {
		a.explaining.Add(1)
		go func() {
			defer a.explaining.Done()
			defer a.summarising.Delete(key)
			lines := a.summariseParts(group, plans)
			if a.ctx.Err() != nil {
				return // jockey is quitting: try again next time
			}
			b, _ := json.Marshal(partsCache{Sig: sig, Lines: lines})
			_ = a.db.Set(key, string(b))
			for _, x := range group {
				a.emitTask(x.ID)
			}
		}()
	}
	return c.Lines
}

// partsPrompt is the prompt of summariseParts.
func (a *App) partsPrompt(group []store.Task, plans map[string]string) string {
	type task struct{ Project, Title, Description, Plan string }
	type offer struct{ Repo, Scope string }
	var d struct {
		Tasks  []task
		Offers []offer // the template's: repositories without a task yet (none: messages create them)
	}
	for _, x := range group {
		d.Tasks = append(d.Tasks, task{a.projectOf(x).Name, x.Title, clip(x.Description, 800), clip(plans[x.ID], 2000)})
	}
	return a.settings.Render(settings.PromptParts, d)
}

// summariseParts asks Claude (Haiku, no tools needed) for one short line per
// part of the group, from each task and its newest plan, and what the plans
// ask of the repositories without a task yet.
func (a *App) summariseParts(group []store.Task, plans map[string]string) map[string]string {
	out := a.haiku(a.partsPrompt(group, plans))
	i, j := strings.Index(string(out), "{"), strings.LastIndex(string(out), "}")
	if i < 0 || j < i {
		return nil
	}
	var got map[string]string
	if json.Unmarshal(out[i:j+1], &got) != nil {
		return nil
	}
	lines := map[string]string{}
	for repo, line := range got {
		if line = strings.TrimSpace(line); line != "" {
			lines[strings.ToLower(repo)] = line
		}
	}
	return lines
}

// clip cuts text to about n bytes, for a prompt.
func clip(text string, n int) string {
	if text = strings.TrimSpace(text); len(text) > n {
		return text[:n] + "…"
	}
	return text
}

// partOf is a project's line in parts, else title.
func partOf(parts map[string]string, p settings.Project, title string) string {
	for _, k := range []string{p.Name, filepath.Base(p.Path)} {
		if line := parts[strings.ToLower(k)]; line != "" {
			return line
		}
	}
	return title
}

// firstLine is the first line of text, for a part the plan gave no overview line.
func firstLine(text string) string {
	line, _, _ := strings.Cut(strings.TrimSpace(text), "\n")
	return line
}

func sistersKey(taskID string) string { return "sisters:" + taskID }

// sisters lists a task's sister tasks that still exist.
func (a *App) sisters(taskID string) []store.Task {
	// Every task of its sister group, linked directly or through another
	// sister: two sisters of the same task know each other too.
	seen := map[string]bool{taskID: true}
	todo := a.sisterLinks(taskID)
	var out []store.Task
	for len(todo) > 0 {
		id := todo[0]
		todo = todo[1:]
		if seen[id] {
			continue
		}
		seen[id] = true
		if t, err := a.db.Task(id); err == nil {
			out = append(out, t)
			todo = append(todo, a.sisterLinks(id)...)
		}
	}
	return out
}

// sisterLinks are the ids a task is directly linked to.
func (a *App) sisterLinks(taskID string) []string {
	v, _ := a.db.Get(sistersKey(taskID))
	var ids []string
	_ = json.Unmarshal([]byte(v), &ids)
	return ids
}

func (a *App) linkSister(taskID, sisterID string) error {
	v, _ := a.db.Get(sistersKey(taskID))
	var ids []string
	_ = json.Unmarshal([]byte(v), &ids)
	if !slices.Contains(ids, sisterID) {
		ids = append(ids, sisterID)
	}
	b, _ := json.Marshal(ids)
	return a.db.Set(sistersKey(taskID), string(b))
}

// projectFor finds the jockey project of a repository named in a plan.
func (a *App) projectFor(repo string) (string, bool) {
	for _, p := range a.settings.Config().Projects {
		if strings.EqualFold(p.Name, repo) || strings.EqualFold(filepath.Base(p.Path), repo) {
			return p.ID, true
		}
	}
	return "", false
}

// stepOf is the step of the work a task handles: the one its plan gave it when
// it was created as a sister task, else the first (the task that started the work).
func (a *App) stepOf(t store.Task) int {
	if n := a.sisterInfo(t.ID).Step; n > 0 {
		return n
	}
	return 1
}

// manySteps says whether the task and its sisters are in more than one step:
// with a single step the names carry no step number.
func (a *App) manySteps(t store.Task, sis []store.Task) bool {
	steps := map[int]bool{}
	for _, x := range append([]store.Task{t}, sis...) {
		steps[a.stepOf(x)] = true
	}
	return len(steps) > 1
}

// sisterInfo is what jockey keeps of a sister task it created.
type sisterInfo struct {
	Key  string `json:"key"`  // the offer it answered, when a follow-up in the task's own repository
	Part string `json:"part"` // what its part does, in a line
	Step int    `json:"step"` // its step of the work
}

func sisterInfoKey(taskID string) string { return "sisterinfo:" + taskID }

func (a *App) sisterInfo(taskID string) (i sisterInfo) {
	v, _ := a.db.Get(sisterInfoKey(taskID))
	_ = json.Unmarshal([]byte(v), &i)
	return i
}

// issueRepo is the repository holding the task's issue.
func (a *App) issueRepo(t store.Task) string {
	if t.IssueRepo != "" {
		return t.IssueRepo
	}
	return a.projectOf(t).Repo
}

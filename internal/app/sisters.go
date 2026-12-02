package app

// Sister tasks: when a plan needs changes in other repositories, it ends
// PLAN.md with a "## Sister tasks" section, one per repository. Next step then offers to
// create, in one click, a sister task per repository: same issue, its own
// worktree, plan and PR. Sisters read each other's run folder to keep what
// they share consistent.

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"

	"jockey/internal/settings"
	"jockey/internal/store"
)

// SisterOffer is a repository a step asks for, without a sister task yet.
type SisterOffer struct {
	Repo    string `json:"repo"`    // as the artifact names it, e.g. okai-tcp-server
	Key     string `json:"key"`     // what CreateSister takes: Repo, or Repo and the title for a follow-up in the task's own repository
	Scope   string `json:"scope"`   // what that part covers
	Project string `json:"project"` // the jockey project for it; "" when not added yet
	Part    string `json:"part"`    // its line in the plan's Parts overview, else the start of Scope
	Step    int    `json:"step"`    // the step of the work it belongs to: parts of a step ship together, later steps after earlier ones
	From    string `json:"-"`       // the artifact that asks for it
}

// SisterRef is a sister task, for the left panel's Sisters.
type SisterRef struct {
	ID      string `json:"id"`
	Project string `json:"project"` // its project's name
	Part    string `json:"part"`    // what its part of the work does, in a line
	Step    int    `json:"step"`    // its step of the work
}

var sisterHeading = regexp.MustCompile(`(?mi)^(#{1,6})\s*(?:sister tasks|other repositories)\s*$`)
var mdHeading = regexp.MustCompile(`^(#{1,6})\s+(.*?)\s*$`)
var otherRepoLine = regexp.MustCompile(`^\s*[-*]\s*\**` + "`?" + `([A-Za-z0-9._/-]+)` + "`?" + `\**\s*(?::|—|–|-)\s*(.+)$`)

// planRepos reads the sister tasks a PLAN.md body asks for: after a "---"
// line, a "## Sister tasks" section with one "### <repository>" each, then
// the description of that task. The older "## Other repositories" section,
// one "- <repository>: <what that part covers>" line each, still works.
func planRepos(body string) []SisterOffer {
	m := sisterHeading.FindStringSubmatchIndex(body)
	if m == nil {
		return nil
	}
	level := m[3] - m[2]
	var out []SisterOffer
	var cur *SisterOffer
	flush := func() {
		if cur != nil {
			cur.Scope = strings.TrimSpace(cur.Scope)
			out = append(out, *cur)
			cur = nil
		}
	}
	for _, l := range strings.Split(body[m[1]:], "\n") {
		if h := mdHeading.FindStringSubmatch(l); h != nil {
			flush()
			if len(h[1]) <= level {
				break // the next section
			}
			if repo := strings.Trim(h[2], "`* "); repo != "" {
				cur = &SisterOffer{Repo: filepath.Base(repo)}
			}
			continue
		}
		if cur != nil {
			cur.Scope += l + "\n"
		} else if r := otherRepoLine.FindStringSubmatch(l); r != nil {
			out = append(out, SisterOffer{Repo: filepath.Base(r[1]), Scope: strings.TrimSpace(r[2])})
		}
	}
	flush()
	return out
}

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
func (a *App) summarised(group []store.Task, offers []SisterOffer, plans map[string]string, sig string) map[string]string {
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
			lines := a.summariseParts(group, offers, plans)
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
func (a *App) partsPrompt(group []store.Task, offers []SisterOffer, plans map[string]string) string {
	type task struct{ Project, Title, Description, Plan string }
	type offer struct{ Repo, Scope string }
	var d struct {
		Tasks  []task
		Offers []offer
	}
	for _, x := range group {
		d.Tasks = append(d.Tasks, task{a.projectOf(x).Name, x.Title, clip(x.Description, 800), clip(plans[x.ID], 2000)})
	}
	for _, o := range offers {
		d.Offers = append(d.Offers, offer{o.Repo, clip(o.Scope, 800)})
	}
	return a.settings.Render(settings.PromptParts, d)
}

// summariseParts asks Claude (Haiku, no tools needed) for one short line per
// part of the group, from each task and its newest plan, and what the plans
// ask of the repositories without a task yet.
func (a *App) summariseParts(group []store.Task, offers []SisterOffer, plans map[string]string) map[string]string {
	out := a.haiku(a.partsPrompt(group, offers, plans))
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

// sisterOffers lists the repositories that the succeeded steps of agents
// allowed to (Settings > Agents: Plan, Implement…) ask for, without a sister
// task yet. A later step's description of a repository wins.
func (a *App) sisterOffers(t store.Task, steps []StepView, agents []settings.Agent) []SisterOffer {
	out := []SisterOffer{}
	if t.Archived {
		return out
	}
	var asked []SisterOffer
	for _, s := range steps {
		if !agentFor(agents, s.Agent).Sisters || !s.Succeeded() {
			continue
		}
		art, _ := a.artifactFor(s.Step)
		if !art.Exists {
			continue
		}
		for _, o := range planRepos(art.Body) {
			o.From = art.Path
			o.Project, _ = a.projectFor(o.Repo)
			o.Key = o.Repo
			if o.Project != "" && o.Project == t.Project {
				o.Key = o.Repo + ": " + offerTitle(o.Scope) // a follow-up in the task's repository: several can share it
			}
			// The plan says which step a part belongs to; else another repository
			// ships with the task, and a follow-up in its repository after it.
			if o.Step = declaredStep(o.Scope); o.Step == 0 {
				o.Step = a.stepOf(t)
				if sameRepo(o) {
					o.Step++
				}
			}
			if i := slices.IndexFunc(asked, func(x SisterOffer) bool { return x.Key == o.Key }); i >= 0 {
				asked[i] = o
			} else {
				asked = append(asked, o)
			}
		}
	}
	sis := a.sisters(t.ID)
	all, _ := a.db.Tasks()
	for _, o := range asked {
		if o.Project != "" && o.Project == t.Project {
			if o.Key == o.Repo { // an entry that gives no title
				continue
			}
			if slices.ContainsFunc(append(sis, t), func(x store.Task) bool { return a.sisterInfo(x.ID).Key == o.Key }) {
				continue // its follow-up task exists
			}
			out = append(out, o)
			continue
		}
		if slices.ContainsFunc(sis, func(x store.Task) bool { return o.Project != "" && x.Project == o.Project }) {
			continue // the group already has it
		}
		if t.Issue != "" && slices.ContainsFunc(all, func(x store.Task) bool { return o.Project != "" && x.Project == o.Project && x.Issue == t.Issue }) {
			continue // a task for the same issue exists there already
		}
		out = append(out, o)
	}
	return out
}

// sameRepo says whether an offer is a follow-up in the task's own repository.
func sameRepo(o SisterOffer) bool { return o.Key != o.Repo }

// offerTitle names a follow-up task: the bold lead of an offer's description
// ("**PR 2 of #1: ….** Start once…"), else its first line.
func offerTitle(scope string) string {
	line := firstLine(scope)
	if rest, ok := strings.CutPrefix(line, "**"); ok {
		if lead, _, ok := strings.Cut(rest, "**"); ok {
			line = lead
		}
	}
	return strings.TrimRight(strings.Trim(line, "*_ "), ". ")
}

var stepTag = regexp.MustCompile(`(?i)\b(?:step|PR)\s*#?(\d+)`)

// declaredStep reads the step a part's description declares in its bold lead
// ("**Step 2: what it does.**", or the older "**PR 2 of #123: ….**"); 0 when
// it does not.
func declaredStep(scope string) int {
	line := firstLine(scope)
	if rest, ok := strings.CutPrefix(line, "**"); ok {
		if lead, _, ok := strings.Cut(rest, "**"); ok {
			line = lead
		}
	}
	if m := stepTag.FindStringSubmatch(line); m != nil {
		n, _ := strconv.Atoi(m[1])
		return n
	}
	return 0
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
	n := a.stepOf(t)
	return slices.ContainsFunc(sis, func(x store.Task) bool { return a.stepOf(x) != n })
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

var prNumber = regexp.MustCompile(`(?i)\bPR\s*#?(\d+)`)

// followUpSuffix names a follow-up task in its slug and branch: pr2 for
// "PR 2 of #123: …", else the first words of the title.
func followUpSuffix(title string) string {
	if m := prNumber.FindStringSubmatch(title); m != nil {
		return "pr" + m[1]
	}
	return strings.TrimPrefix(LocalSlug(title), "local-")
}

// CreateSister creates the sister task for an offer of the task's plan, by
// its Key (the repository, in general): same issue (still the original
// repository's), same branch name, a description saying which part it
// handles, then runs its Plan. A follow-up in the task's own repository gets
// a branch and a slug of its own, since the first task keeps its own.
func (a *App) CreateSister(taskID, key string) (TaskView, error) {
	t, err := a.db.Task(taskID)
	if err != nil {
		return TaskView{}, err
	}
	v, err := a.view(t)
	if err != nil {
		return TaskView{}, err
	}
	i := slices.IndexFunc(v.Next.Sisters, func(o SisterOffer) bool { return o.Key == key })
	if i < 0 {
		return TaskView{}, fmt.Errorf("no step asks for a sister task in %s", key)
	}
	o := v.Next.Sisters[i]
	repo := o.Repo
	if o.Project == "" {
		return TaskView{}, fmt.Errorf("add %s in Settings > Projects first", repo)
	}
	p := a.projectOf(t)
	ref := "#" + t.Issue
	if t.Issue == "" {
		ref = t.Title
	}
	desc := fmt.Sprintf("Sister task of %s task %s (%s). Handle only the %s part, which is step %d of the work: %s\n\n"+
		"The %s part is described in %s (its run folder %s holds the plan and every step). Read them, and keep what both repositories share (APIs, messages, field names) consistent with it.",
		p.Name, ref, t.Title, repo, o.Step, o.Scope, p.Name, o.From, a.runDir(p, t))
	branch, slug, title := branchName(t), "", ""
	if sameRepo(o) {
		title = offerTitle(o.Scope)
		suffix := followUpSuffix(title)
		branch, slug = branchName(t)+"-"+suffix, t.Slug+"-"+suffix
		desc = fmt.Sprintf("Follow-up of %s task %s (%s), in the same repository, on its own branch, step %d of the work: %s\n\n"+
			"It follows the first task, described in %s (its run folder %s holds the plan and every step). Read them first: the work of that task is what this one builds on.",
			p.Name, ref, t.Title, o.Step, o.Scope, o.From, a.runDir(p, t))
	}
	sv, err := a.createTask(o.Project, t.Issue, a.issueRepo(t), desc, branch, slug, false, nil)
	if err != nil {
		return TaskView{}, err
	}
	info := sisterInfo{Step: o.Step}
	if sameRepo(o) {
		info.Key, info.Part = o.Key, title
	}
	raw, _ := json.Marshal(info)
	if err := a.db.Set(sisterInfoKey(sv.ID), string(raw)); err != nil {
		return sv, err
	}
	if err := a.updateTask(sv.ID, func(x *store.Task) error {
		x.Sister = true
		if title != "" {
			x.Title = title
		}
		return nil
	}); err != nil {
		return sv, err
	}
	// Linked with every task of the group, not only the one that asked.
	for _, x := range append([]store.Task{t}, a.sisters(t.ID)...) {
		if x.ID == sv.ID {
			continue
		}
		if err := a.linkSister(x.ID, sv.ID); err != nil {
			return sv, err
		}
		if err := a.linkSister(sv.ID, x.ID); err != nil {
			return sv, err
		}
	}
	// Linked first, so its Plan already sees the sister.
	if first, ok := settings.First(a.settings.Agents()); ok {
		if _, err := a.StartStep(sv.ID, first.ID, "", 0); err != nil {
			a.toast("Could not start "+first.Name, err.Error())
		}
	}
	a.emitTask(t.ID)
	return a.GetTask(sv.ID)
}

// issueRepo is the repository holding the task's issue.
func (a *App) issueRepo(t store.Task) string {
	if t.IssueRepo != "" {
		return t.IssueRepo
	}
	return a.projectOf(t).Repo
}

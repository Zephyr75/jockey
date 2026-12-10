package app

import (
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"jockey/internal/artifacts"
	"jockey/internal/github"
	"jockey/internal/gitops"
	"jockey/internal/settings"
	"jockey/internal/store"
	"jockey/internal/zed"
)

// ListTasks returns every task with its steps, active and archived.
func (a *App) ListTasks() ([]TaskView, error) { return a.listViews(false) }

// listViews builds every task's view, light or not (see viewOf).
func (a *App) listViews(light bool) ([]TaskView, error) {
	tasks, err := a.db.Tasks()
	if err != nil {
		return nil, err
	}
	// A view runs git in the task's worktree: several at once, not one
	// repository after the other.
	out := make([]TaskView, len(tasks))
	errs := make([]error, len(tasks))
	var wg sync.WaitGroup
	sem := make(chan struct{}, 8)
	for i, t := range tasks {
		wg.Add(1)
		sem <- struct{}{}
		go func() {
			defer func() { <-sem; wg.Done() }()
			out[i], errs[i] = a.viewOf(t, light)
		}()
	}
	wg.Wait()
	if err := errors.Join(errs...); err != nil {
		return nil, err
	}
	return out, nil
}

// WarmTasks has the full view of each task Bootstrap sent light come as
// task:changed events, the ones in open tabs first. The window calls it once
// it listens to them.
func (a *App) WarmTasks() { go a.warmTasks() }

func (a *App) warmTasks() {
	var tabs struct {
		Tabs []struct{ Task string }
	}
	saved, _ := a.db.Get("tabs")
	_ = json.Unmarshal([]byte(saved), &tabs)
	ts, err := a.db.Tasks()
	if err != nil {
		return
	}
	rank := func(t store.Task) int {
		return slices.IndexFunc(tabs.Tabs, func(x struct{ Task string }) bool { return x.Task == t.ID })
	}
	slices.SortStableFunc(ts, func(x, y store.Task) int {
		rx, ry := rank(x), rank(y)
		if rx < 0 {
			rx = len(tabs.Tabs)
		}
		if ry < 0 {
			ry = len(tabs.Tabs)
		}
		return rx - ry
	})
	for _, t := range ts {
		if a.ctx.Err() != nil {
			return
		}
		a.emitTask(t.ID)
	}
}

// GetTask returns one task.
func (a *App) GetTask(id string) (TaskView, error) {
	t, err := a.db.Task(id)
	if err != nil {
		return TaskView{}, err
	}
	return a.view(t)
}

func (a *App) emitTask(id string) {
	a.emitMu.Lock()
	defer a.emitMu.Unlock()
	v, err := a.GetTask(id)
	if err != nil {
		return
	}
	a.emit(EvTask, v)
}

func (a *App) emitAllTasks() {
	a.emitMu.Lock()
	defer a.emitMu.Unlock()
	tasks, err := a.ListTasks()
	if err != nil {
		return
	}
	for _, v := range tasks {
		a.emit(EvTask, v)
	}
}

// issueRef is an issue as New task takes it: 123, #123, owner/name#123 or
// the issue's URL. Without a repository it is in the project's issues
// repository; with one it may be elsewhere (an issue of another repository).
var issueRef = regexp.MustCompile(`^(?:(?:https://github\.com/)?([\w.-]+/[\w.-]+)(?:#|/issues/))?#?(\d+)$`)

// issueTarget splits an issue reference into the repository holding it and
// its number.
func (a *App) issueTarget(p settings.Project, ref string) (repo, num string, err error) {
	m := issueRef.FindStringSubmatch(strings.TrimSpace(ref))
	if m == nil {
		return "", "", errors.New("the issue must be a number, owner/name#number or an issue URL")
	}
	repo = m[1]
	if repo == "" {
		repo = a.settings.Config().IssuesOf(p)
	}
	if repo == "" {
		return "", "", errors.New("the project has no GitHub repo")
	}
	return repo, m[2], nil
}

// IssueTitle fetches an issue's title for the New task dialog.
func (a *App) IssueTitle(projectID, issue string) (string, error) {
	p, ok := a.settings.Project(projectID)
	if !ok {
		return "", fmt.Errorf("unknown project %q", projectID)
	}
	repo, num, err := a.issueTarget(p, issue)
	if err != nil {
		return "", err
	}
	return a.gh.IssueTitle(a.ctx, repo, num)
}

// MyIssues lists the open issues assigned to you (the gh user) in the
// repository holding the project's issues, then, when the project uses a
// common issues repository, in the project's own repository: the issues of
// a repository are not always filed in the common one. Each carries its
// repository.
func (a *App) MyIssues(projectID string) ([]github.Issue, error) {
	p, ok := a.settings.Project(projectID)
	if !ok {
		return nil, fmt.Errorf("unknown project %q", projectID)
	}
	repo := a.settings.Config().IssuesOf(p)
	if repo == "" {
		return nil, errors.New("the project has no GitHub repo")
	}
	is, err := a.gh.MyIssues(a.ctx, repo)
	if err != nil {
		return nil, err
	}
	if p.Repo != "" && p.Repo != repo {
		if own, err := a.gh.MyIssues(a.ctx, p.Repo); err == nil { // a repository without issues must not hide the others
			is = append(is, own...)
		}
	}
	return is, nil
}

// OpenIssues lists the open issues of the same repositories as MyIssues, for
// the New task search: yours first, each with its labels and last update.
func (a *App) OpenIssues(projectID string) ([]github.Issue, error) {
	p, ok := a.settings.Project(projectID)
	if !ok {
		return nil, fmt.Errorf("unknown project %q", projectID)
	}
	repo := a.settings.Config().IssuesOf(p)
	if repo == "" {
		return nil, errors.New("the project has no GitHub repo")
	}
	is, err := a.gh.OpenIssues(a.ctx, repo)
	if err != nil {
		return nil, err
	}
	if p.Repo != "" && p.Repo != repo {
		if own, err := a.gh.OpenIssues(a.ctx, p.Repo); err == nil { // a repository without issues must not hide the others
			is = append(is, own...)
		}
	}
	return is, nil
}

var nonWord = regexp.MustCompile(`[^a-z0-9 ]+`)

// LocalSlug is local-<first three words of the description>.
func LocalSlug(desc string) string {
	words := strings.Fields(nonWord.ReplaceAllString(strings.ToLower(desc), " "))
	if len(words) > 3 {
		words = words[:3]
	}
	if len(words) == 0 {
		return "local-task"
	}
	return "local-" + strings.Join(words, "-")
}

// checkBranch validates a new task's branch name.
func (a *App) checkBranch(p settings.Project, tasks []store.Task, prefix, branch string) error {
	if !strings.HasPrefix(branch, prefix) || len(branch) == len(prefix) {
		return fmt.Errorf("the branch must start with %q and name the task, e.g. %sfix-unlock-retry", prefix, prefix)
	}
	if _, err := a.git.Run(a.ctx, p.Path, "check-ref-format", "--branch", branch); err != nil {
		return fmt.Errorf("%q is not a valid branch name", branch)
	}
	for _, t := range tasks {
		if t.Project == p.ID && branchName(t) == branch {
			return fmt.Errorf("task %q already uses the branch %s", t.Title, branch)
		}
	}
	if _, err := a.git.Run(a.ctx, p.Path, "show-ref", "--verify", "--quiet", "refs/heads/"+branch); err == nil {
		return fmt.Errorf("the branch %s already exists in %s", branch, p.Name)
	}
	return nil
}

func titleFromDescription(desc string) string {
	line := strings.TrimSpace(strings.SplitN(strings.TrimSpace(desc), "\n", 2)[0])
	line = strings.TrimRight(line, ".")
	if r := []rune(line); len(r) > 80 {
		line = string(r[:77]) + "…"
	}
	return line
}

// CreateTask creates a task, its branch and worktree, and optionally starts
// the first agent. branch must start with the prefix in Settings; "" picks
// prefix + the task's slug.
// files are copied to the run dir's attachments/, which TASK.md lists.
func (a *App) CreateTask(projectID, issue, description, branch string, runPlan bool, files []string) (TaskView, error) {
	return a.createTask(projectID, issue, "", description, branch, "", runPlan, files)
}

// createTask is CreateTask; issueRepo is the repository holding the issue
// when it is not the project's (a sister task), else "". slug names the task
// (its run folder and worktree) instead of the issue number, for a follow-up
// of a task of the same issue in the same project.
func (a *App) createTask(projectID, issue, issueRepo, description, branch, slug string, runPlan bool, files []string) (TaskView, error) {
	issue = strings.TrimSpace(issue)
	description = strings.TrimSpace(description)
	branch = strings.TrimSpace(branch)
	if issue == "" && description == "" {
		return TaskView{}, errors.New("add a GitHub issue number, a description, or both")
	}
	p, ok := a.settings.Project(projectID)
	if !ok {
		return TaskView{}, fmt.Errorf("unknown project %q", projectID)
	}
	if issue != "" {
		m := issueRef.FindStringSubmatch(issue)
		if m == nil {
			return TaskView{}, errors.New("the issue must be a number, owner/name#number or an issue URL")
		}
		if m[1] != "" {
			issueRepo = m[1]
		}
		issue = m[2]
	}
	if issueRepo == "" { // not a sister task: where the project's issues live
		issueRepo = a.settings.Config().IssuesOf(p)
	}
	if issueRepo == p.Repo {
		issueRepo = ""
	}
	repo := p.Repo
	if issueRepo != "" {
		repo = issueRepo
	}
	if issue != "" && repo == "" {
		return TaskView{}, fmt.Errorf("%s has no GitHub repo: leave the issue empty for a LOCAL task", p.Name)
	}
	for _, f := range files {
		if st, err := os.Stat(f); err != nil || !st.Mode().IsRegular() {
			return TaskView{}, fmt.Errorf("cannot attach %s: not a readable file", f)
		}
	}

	all, err := a.db.Tasks()
	if err != nil {
		return TaskView{}, err
	}
	taken := map[string]bool{}
	for _, t := range all {
		if t.Project == p.ID {
			taken[t.Slug] = true
		}
	}
	switch {
	case slug != "":
		base := slug
		for i := 2; taken[slug]; i++ {
			slug = fmt.Sprintf("%s-%d", base, i)
		}
	case issue == "":
		base := LocalSlug(description)
		slug = base
		for i := 2; taken[slug]; i++ {
			slug = fmt.Sprintf("%s-%d", base, i)
		}
	default:
		slug = issue
	}
	if slug == issue && taken[slug] {
		return TaskView{}, fmt.Errorf("a task for #%s already exists in %s", issue, p.Name)
	}

	title := ""
	if issue != "" {
		if t, err := a.gh.IssueTitle(a.ctx, repo, issue); err == nil && t != "" {
			title = t
		} else {
			title = "Issue #" + issue
		}
	} else {
		title = titleFromDescription(description)
	}

	prefix := a.settings.Config().BranchPrefix
	if branch == "" {
		branch = prefix + slug
	}
	if err := a.checkBranch(p, all, prefix, branch); err != nil {
		return TaskView{}, err
	}

	t := store.Task{
		ID: p.ID + ":" + slug, Project: p.ID, Slug: slug, Issue: issue, IssueRepo: issueRepo, Title: title, Description: description,
		Branch: branch, CreatedAt: time.Now(),
	}
	if pat := excludePattern(p); pat != "" {
		if _, err := a.git.EnsureExcluded(a.ctx, p.Path, pat); err != nil {
			return TaskView{}, err
		}
	}
	if err := a.git.AddWorktree(a.ctx, p.Path, worktreePath(p, t), branchName(t), p.BaseBranch); err != nil {
		return TaskView{}, err
	}
	if err := a.db.SaveTask(t); err != nil {
		return TaskView{}, err
	}
	if _, err := copyAttachments(a.runDir(p, t), files); err != nil {
		return TaskView{}, err
	}
	if err := a.writeIssueFile(p, t); err != nil {
		a.toast("Could not copy issue #"+t.Issue, err.Error())
	}
	if err := a.writeTaskFile(p, t); err != nil {
		return TaskView{}, err
	}
	if runPlan {
		if first, ok := settings.First(a.settings.Agents()); ok {
			if _, err := a.StartStep(t.ID, first.ID, "", 0); err != nil {
				a.toast("Could not start "+first.Name, err.Error())
			}
		}
	}
	a.emitTask(t.ID)
	a.nameTasks(t.ID)
	return a.GetTask(t.ID)
}

func (a *App) updateTask(id string, fn func(*store.Task) error) error {
	a.mu.Lock()
	t, err := a.db.Task(id)
	if err == nil {
		if err = fn(&t); err == nil {
			err = a.db.SaveTask(t)
		}
	}
	a.mu.Unlock()
	if err == nil {
		a.emitTask(id)
	}
	return err
}

func (a *App) stopTaskSessions(taskID string) {
	steps, _ := a.db.Steps(taskID)
	for _, s := range steps {
		a.run.Stop(s.ID)
	}
}

// ArchiveTask moves a task to the Archive by hand: the task that started the
// work (the big sister) takes its sister tasks along.
func (a *App) ArchiveTask(id string) error {
	t, err := a.db.Task(id)
	if err != nil {
		return err
	}
	ids := []string{id}
	if !t.Sister {
		for _, x := range a.sisters(id) {
			if !x.Archived {
				ids = append(ids, x.ID)
			}
		}
	}
	at := time.Now()
	for _, x := range ids {
		a.stopTaskSessions(x)
		if err := a.updateTask(x, func(t *store.Task) error {
			t.Archived, t.ArchivedAt, t.Starred = true, at, false
			return nil
		}); err != nil {
			return err
		}
	}
	return nil
}

// SetInactive sets a sister task aside once done (greyed in Tasks), or back.
func (a *App) SetInactive(id string, inactive bool) error {
	return a.updateTask(id, func(t *store.Task) error {
		t.Inactive = inactive
		return nil
	})
}

// StarTask highlights a task in Tasks, or no longer.
func (a *App) StarTask(id string, on bool) error {
	return a.updateTask(id, func(t *store.Task) error {
		t.Starred = on
		return nil
	})
}

// StarStep highlights a step in the Steps panel, or no longer.
func (a *App) StarStep(stepID string, on bool) error {
	s, err := a.db.Step(stepID)
	if err != nil {
		return err
	}
	if _, changed := a.updateStep(stepID, func(s *store.Step) bool {
		if s.Starred == on {
			return false
		}
		s.Starred = on
		return true
	}); changed {
		a.emitTask(s.TaskID)
	}
	return nil
}

// RestoreTask moves an archived task back to Tasks, with the sister tasks
// archived along with it.
func (a *App) RestoreTask(id string) error {
	if err := a.restoreTask(id); err != nil {
		return err
	}
	for _, x := range a.sisters(id) {
		if x.Archived && !x.WorktreeRemoved {
			_ = a.restoreTask(x.ID) // one that cannot come back stays in the Archive
		}
	}
	return nil
}

func (a *App) restoreTask(id string) error {
	return a.updateTask(id, func(t *store.Task) error {
		if _, ok := a.settings.Project(t.Project); !ok {
			return fmt.Errorf("add the project %s back in Settings > Projects first", t.Project)
		}
		if t.WorktreeRemoved {
			return errors.New("the worktree was removed; this task can no longer run")
		}
		t.Archived = false
		if t.PRState != "open" {
			t.PRNumber, t.PRState, t.PRURL = 0, "", ""
		}
		return nil
	})
}

// removeWorktree removes a task's worktree and branch (after the UI asked
// for confirmation). The task stays in the Archive.
func (a *App) removeWorktree(id string) ([]string, error) {
	t, err := a.db.Task(id)
	if err != nil {
		return nil, err
	}
	if _, ok := a.settings.Project(t.Project); !ok {
		// Without the project, jockey no longer knows the repository: git
		// would run in whatever directory jockey started in.
		return nil, fmt.Errorf("the project %s is no longer in Settings > Projects, so Jockey cannot find its repository", t.Project)
	}
	a.stopTaskSessions(id)
	p := a.projectOf(t)
	var lines []string
	g := gitops.Git{Log: func(l string) { lines = append(lines, l) }}
	if err := g.RemoveWorktree(a.ctx, p.Path, worktreePath(p, t), branchName(t)); err != nil {
		return lines, err
	}
	return lines, a.updateTask(id, func(t *store.Task) error {
		t.WorktreeRemoved = true
		if !t.Archived {
			t.Archived, t.ArchivedAt = true, time.Now()
		}
		return nil
	})
}

// DeleteTask removes an archived task for good: its worktree and local
// branch (the pushed branch and the PR stay on GitHub), its run files
// (artifacts) and its steps in jockey.
func (a *App) DeleteTask(id string) ([]string, error) {
	t, err := a.db.Task(id)
	if err != nil {
		return nil, err
	}
	if !t.Archived {
		return nil, errors.New("archive the task before deleting it")
	}
	var lines []string
	if _, ok := a.settings.Project(t.Project); !ok {
		lines = append(lines, "the project "+t.Project+" is no longer in Settings > Projects: its repository, worktree and branch were left alone")
	} else if !t.WorktreeRemoved {
		if lines, err = a.removeWorktree(id); err != nil {
			return lines, err
		}
	}
	a.stopTaskSessions(id)
	p := a.projectOf(t)
	if t.Slug != "" {
		if err := os.RemoveAll(a.runDir(p, t)); err != nil {
			return lines, err
		}
		lines = append(lines, "removed "+a.runDir(p, t))
	}
	if err := a.db.DeleteTask(id); err != nil {
		return lines, err
	}
	a.emit(EvRemoved, map[string]string{"id": id})
	return lines, nil
}

// OpenRunDir opens the folder holding the task's artifacts (TASK.md, PLAN.md,
// REVIEW-n.md, …) in the file manager.
func (a *App) OpenRunDir(taskID string) error {
	t, err := a.db.Task(taskID)
	if err != nil {
		return err
	}
	dir := a.runDir(a.projectOf(t), t)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	return openWith(dir)
}

// openWith opens a folder or link with the desktop's default application.
func openWith(target string) error {
	opener := "xdg-open"
	switch runtime.GOOS {
	case "darwin":
		opener = "open"
	case "windows":
		opener = "explorer"
	}
	cmd := exec.Command(opener, target)
	if err := cmd.Start(); err != nil {
		return fmt.Errorf("%s %s: %w", opener, target, err)
	}
	go func() { _ = cmd.Wait() }()
	return nil
}

// OpenInZed opens the task's worktree, or for a step with a commit a view
// worktree showing only that step's changes. It returns the commands run.
func (a *App) OpenInZed(taskID, stepID string) ([]string, error) {
	t, err := a.db.Task(taskID)
	if err != nil {
		return nil, err
	}
	p := a.projectOf(t)
	cmd := a.settings.Config().ZedCommand
	path := worktreePath(p, t)
	if t.WorktreeRemoved {
		return nil, errors.New("the worktree was removed")
	}
	var lines []string
	targets := []string{path}
	if stepID != "" {
		if _, err := a.db.Step(stepID); err != nil {
			return nil, err
		}
		sha := ""
		if ch, err := a.StepChanges(stepID); err == nil && ch.Source == "commit" {
			sha = ch.SHA // its segment's commit
		}
		if sha != "" {
			// Zed's own commit view, in the task's worktree. Zed shows a commit
			// only in a repo it has open, so the folder goes in the same call.
			// Uncommitted work opens the worktree, where Zed shows it.
			full, err := a.git.Run(a.ctx, path, "rev-parse", sha)
			if err != nil {
				return nil, err
			}
			targets = append(targets, "zed://git/commit/"+full+"?repo="+url.QueryEscape(path))
		}
	}
	lines = append(lines, "$ "+cmd+" "+strings.Join(targets, " "))
	return lines, zed.Open(cmd, targets...)
}

// OpenProjectInZed opens a project's repository.
func (a *App) OpenProjectInZed(projectID string) error {
	p, ok := a.settings.Project(projectID)
	if !ok {
		return fmt.Errorf("unknown project %q", projectID)
	}
	return zed.Open(a.settings.Config().ZedCommand, p.Path)
}

// ReadArtifact returns the step's parsed artifact, shown in its Preview tab.
func (a *App) ReadArtifact(stepID string) (artifacts.Artifact, error) {
	s, err := a.db.Step(stepID)
	if err != nil {
		return artifacts.Artifact{}, err
	}
	t, err := a.db.Task(s.TaskID)
	if err != nil {
		return artifacts.Artifact{}, err
	}
	ag := agentFor(a.settings.Agents(), s.Agent)
	dir := a.runDir(a.projectOf(t), t)
	return artifacts.Read(filepath.Join(dir, ag.ArtifactName(s.N)))
}

// onArtifact tells the frontend an artifact changed so the Preview reloads.
func (a *App) onArtifact(path string) {
	rel, err := filepath.Rel(filepath.Join(a.Home, "runs"), path)
	if err != nil {
		return
	}
	parts := strings.Split(rel, string(filepath.Separator))
	if len(parts) != 3 {
		return
	}
	tasks, err := a.db.Tasks()
	if err != nil {
		return
	}
	for _, t := range tasks {
		if t.Slug == parts[1] && a.projectOf(t).Name == parts[0] {
			a.emit(EvArtifact, map[string]string{"taskId": t.ID, "file": parts[2]})
		}
	}
}

// collectChecks caches the PR's CI checks, for the task view.
func (a *App) collectChecks(t store.Task) {
	cs, err := a.gh.Checks(a.ctx, a.projectOf(t).Repo, t.PRNumber)
	if err != nil {
		return
	}
	a.checksMu.Lock()
	old, had := a.checks[t.ID]
	cs = keepRerun(t.ID, old, cs, a.missing, time.Now())
	a.checks[t.ID] = cs
	a.checksMu.Unlock()
	if !had || !slices.Equal(old, cs) {
		a.emitTask(t.ID)
	}
	a.settleCopilotStep(t) // a review waiting for CI ends when CI does
	a.recheckCopilot(t)
}

// rerunGap is how long a failed check missing from its PR still counts as
// running. Rerunning a job takes it off the PR a moment before its new run
// appears: seen in that gap, CI looked passed and a failed Copilot step
// passed (task 9848: the new job came a second after jockey refreshed).
const rerunGap = 2 * time.Minute

// keepRerun returns cs plus, as pending, each check old had failed (or kept
// pending here) that cs lacks, for rerunGap after it went missing. missing
// holds when each went missing, by task id and check.
func keepRerun(taskID string, old, cs []github.Check, missing map[string]time.Time, now time.Time) []github.Check {
	key := func(c github.Check) string { return taskID + "\x00" + c.Workflow + "\x00" + c.Name }
	here := map[string]bool{}
	for _, c := range cs {
		here[key(c)] = true
		delete(missing, key(c))
	}
	for _, c := range old {
		k := key(c)
		since, kept := missing[k]
		if here[k] || (!kept && c.Bucket != "fail" && c.Bucket != "cancel") {
			continue
		}
		if !kept {
			since, missing[k] = now, now
		}
		if now.Sub(since) < rerunGap {
			c.Bucket = "pending"
			cs = append(cs, c)
		} else {
			delete(missing, k)
		}
	}
	return cs
}

// readyLabel marks a PR ready for a human review.
const readyLabel = "ready"

// MarkPRReady turns the task's draft PR into one ready for review and adds
// the ready label.
func (a *App) MarkPRReady(taskID string) error {
	t, err := a.db.Task(taskID)
	if err != nil {
		return err
	}
	if t.PRNumber == 0 || t.PRState != "open" {
		return errors.New("the task has no open pull request")
	}
	repo := a.projectOf(t).Repo
	if err := a.gh.MarkReady(a.ctx, repo, t.PRNumber); err != nil {
		return err
	}
	labels := a.labelsOf(t.ID)
	a.setPR(t.ID, labels, false)
	if slices.Contains(labels, readyLabel) {
		return nil
	}
	if err := a.gh.AddLabel(a.ctx, repo, t.PRNumber, readyLabel); err != nil {
		return err
	}
	a.setPR(t.ID, append(slices.Clone(labels), readyLabel), false)
	return nil
}

// setPR caches a PR's labels and draft flag, for the task view.
func (a *App) setPR(taskID string, labels []string, draft bool) {
	a.checksMu.Lock()
	old, had := a.labels[taskID]
	wasDraft := a.drafts[taskID]
	a.labels[taskID], a.drafts[taskID] = labels, draft
	a.checksMu.Unlock()
	if !had || !slices.Equal(old, labels) || wasDraft != draft {
		a.emitTask(taskID)
	}
}

func (a *App) setConflict(taskID string, c bool) {
	a.checksMu.Lock()
	old := a.conflict[taskID]
	a.conflict[taskID] = c
	a.checksMu.Unlock()
	if old != c {
		a.emitTask(taskID)
	}
}

// collectFeedback keeps what reviewers still ask for on the task's PR.
func (a *App) collectFeedback(t store.Task) {
	fs, err := a.gh.Feedback(a.ctx, a.projectOf(t).Repo, t.PRNumber)
	if err != nil {
		log.Printf("feedback of PR #%d: %v", t.PRNumber, err)
		return
	}
	a.checksMu.Lock()
	old, _ := json.Marshal(a.feedback[t.ID])
	a.feedback[t.ID] = fs
	a.checksMu.Unlock()
	if now, _ := json.Marshal(fs); string(now) != string(old) {
		a.emitTask(t.ID)
	}
	a.recheckCopilot(t)
}

func (a *App) feedbackOf(taskID string) []github.Feedback {
	a.checksMu.Lock()
	defer a.checksMu.Unlock()
	if fs := a.feedback[taskID]; fs != nil {
		return fs
	}
	return []github.Feedback{}
}

var driftMu, releaseMu sync.Mutex

// pollDrift counts, for each active task, the commits of origin/<base> its
// branch lacks: jockey fetches each project's base branch first.
func (a *App) pollDrift() {
	if !driftMu.TryLock() {
		return
	}
	defer driftMu.Unlock()
	tasks, err := a.db.Tasks()
	if err != nil {
		return
	}
	fetched := map[string]bool{}
	for _, t := range tasks {
		if t.Archived || t.WorktreeRemoved || (t.PRState != "" && t.PRState != "open") {
			continue
		}
		p := a.projectOf(t)
		if p.Path == "" || p.BaseBranch == "" {
			continue
		}
		if _, ok := fetched[p.ID]; !ok {
			_, err := a.git.Run(a.ctx, p.Path, "fetch", "--quiet", "origin", p.BaseBranch)
			fetched[p.ID] = err == nil
		}
		if !fetched[p.ID] {
			continue
		}
		out, err := a.git.Run(a.ctx, worktreePath(p, t), "rev-list", "--count", "HEAD..origin/"+p.BaseBranch)
		if err != nil {
			continue
		}
		n, _ := strconv.Atoi(strings.TrimSpace(out))
		a.checksMu.Lock()
		old, had := a.behind[t.ID]
		a.behind[t.ID] = n
		a.checksMu.Unlock()
		if !had || old != n {
			a.emitTask(t.ID)
		}
	}
}

// stagesOf are the branches a merged PR travels through after its base on the
// way to production, in order: qa, then master or main, whichever the
// repository has on origin (the base itself excluded). pollReleases keeps
// them for the views.
func (a *App) stagesOf(p settings.Project) []string {
	a.checksMu.Lock()
	defer a.checksMu.Unlock()
	return a.stages[p.ID]
}

func (a *App) findStages(p settings.Project) []string {
	var out []string
	for _, b := range []string{"qa", "master", "main"} {
		if b == p.BaseBranch {
			continue
		}
		if _, err := a.git.Run(a.ctx, p.Path, "rev-parse", "--verify", "-q", "origin/"+b); err == nil {
			out = append(out, b)
		}
	}
	return out
}

// pollReleases follows merged PRs: it records the furthest of the project's
// stages (see stagesOf) whose branch has the PR's merge commit, until the
// last one has it.
func (a *App) pollReleases() {
	if !releaseMu.TryLock() {
		return
	}
	defer releaseMu.Unlock()
	tasks, err := a.db.Tasks()
	if err != nil {
		return
	}
	fetched := map[string]bool{}
	for _, t := range tasks {
		if t.PRState != "merged" || t.PRNumber == 0 {
			continue
		}
		p := a.projectOf(t)
		if p.Path == "" {
			continue
		}
		stages := a.findStages(p)
		a.checksMu.Lock()
		a.stages[p.ID] = stages
		a.checksMu.Unlock()
		if len(stages) == 0 || t.Release == stages[len(stages)-1] {
			continue
		}
		stored := t.MergeSHA
		if t.MergeSHA == "" { // merged before jockey kept it
			pr, err := a.gh.PRState(a.ctx, p.Repo, t.PRNumber)
			if err != nil || pr.Merge == "" {
				continue
			}
			t.MergeSHA = pr.Merge
		}
		if _, ok := fetched[p.ID]; !ok {
			_, err := a.git.Run(a.ctx, p.Path, append([]string{"fetch", "--quiet", "origin", p.BaseBranch}, stages...)...)
			fetched[p.ID] = err == nil
		}
		if !fetched[p.ID] {
			continue
		}
		release := ""
		for _, st := range stages {
			if _, err := a.git.Run(a.ctx, p.Path, "merge-base", "--is-ancestor", t.MergeSHA, "origin/"+st); err == nil {
				release = st
			}
		}
		if release == t.Release && t.MergeSHA == stored {
			continue
		}
		_ = a.updateTask(t.ID, func(x *store.Task) error {
			x.MergeSHA, x.Release = t.MergeSHA, release
			return nil
		})
		a.emitTask(t.ID)
	}
}

func (a *App) behindOf(taskID string) int {
	a.checksMu.Lock()
	defer a.checksMu.Unlock()
	return a.behind[taskID]
}

func (a *App) conflictOf(taskID string) bool {
	a.checksMu.Lock()
	defer a.checksMu.Unlock()
	return a.conflict[taskID]
}

// draftOf says whether the task's PR is a draft. Until the first poll has
// told, it is one: most are, and a PR then turning ready is better news than
// the other way round.
func (a *App) draftOf(taskID string) bool {
	a.checksMu.Lock()
	defer a.checksMu.Unlock()
	draft, known := a.drafts[taskID]
	return draft || !known
}

func (a *App) labelsOf(taskID string) []string {
	a.checksMu.Lock()
	defer a.checksMu.Unlock()
	return a.labels[taskID]
}

func (a *App) checksOf(taskID string) []github.Check {
	a.checksMu.Lock()
	defer a.checksMu.Unlock()
	return a.checks[taskID]
}

// OpenURL opens a web link in the browser: a PR, a CI run, or a link clicked
// in a report, the chat or an issue (the window opens no new windows itself).
func (a *App) OpenURL(link string) error {
	u, err := url.Parse(link)
	if err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.Host == "" {
		return fmt.Errorf("not a web link: %q", link)
	}
	return openWith(link)
}

// pollPRs records the state of merged or closed PRs, and collects the CI
// checks and Copilot reviews of the open ones. Only the user archives a task.
func (a *App) pollPRs() {
	if !a.pollMu.TryLock() {
		return
	}
	defer a.pollMu.Unlock()
	tasks, err := a.db.Tasks()
	if err != nil {
		return
	}
	for _, t := range tasks {
		a.pollPR(t)
	}
}

// PRDescription is the PR's description as GitHub has it, for the PR page
// (under the checks): fetched when the page opens, with its images loading
// through jockey (see previewImages). Empty without a PR or a description.
func (a *App) PRDescription(taskID string) (string, error) {
	t, err := a.db.Task(taskID)
	if err != nil || t.PRNumber == 0 {
		return "", err
	}
	_, body, err := a.gh.PRDoc(a.ctx, a.projectOf(t).Repo, t.PRNumber)
	if err != nil {
		return "", err
	}
	return previewImages(prMarkdown(body)), nil
}

// RefreshPR checks the task's PR now: its state, CI checks and Copilot's
// review, without waiting for the next minute.
func (a *App) RefreshPR(taskID string) error {
	t, err := a.db.Task(taskID)
	if err != nil {
		return err
	}
	a.pollMu.Lock() // after a poll already running
	a.pollPR(t)
	a.pollMu.Unlock()
	a.pollDrift()
	a.emitTask(t.ID)
	return nil
}

// RerunChecks starts the PR's CI checks again: the one whose link is given,
// or every one when link is empty (each workflow run once).
func (a *App) RerunChecks(taskID, link string) error {
	t, err := a.db.Task(taskID)
	if err != nil {
		return err
	}
	if t.PRNumber == 0 || t.PRState != "open" {
		return errors.New("the task has no open pull request")
	}
	repo := a.projectOf(t).Repo
	var errs []error
	if link != "" {
		run, job := github.RunOf(link)
		if run == "" {
			return errors.New("this check is not a GitHub Actions job: rerun it from GitHub")
		}
		errs = append(errs, a.gh.Rerun(a.ctx, repo, run, job))
	} else {
		checks := a.checksOf(t.ID)
		seen := map[string]bool{}
		for _, c := range checks {
			if run, _ := github.RunOf(c.Link); run != "" && !seen[run] {
				seen[run] = true
				errs = append(errs, a.gh.Rerun(a.ctx, repo, run, ""))
			}
		}
		if len(seen) == 0 {
			return errors.New("no GitHub Actions check to rerun")
		}
	}
	go a.RefreshPR(taskID)
	return errors.Join(errs...)
}

// RequestCopilotReview asks Copilot to review the PR again. A Copilot step
// waits for the review (a new one unless one already waits).
func (a *App) RequestCopilotReview(taskID string) error {
	t, err := a.db.Task(taskID)
	if err != nil {
		return err
	}
	if t.PRNumber == 0 || t.PRState != "open" {
		return errors.New("the task has no open pull request")
	}
	if a.waitingCopilot(t.ID) != nil {
		return a.gh.RequestCopilot(a.ctx, a.projectOf(t).Repo, t.PRNumber)
	}
	var ferr error
	a.runCopilot(t.ID, func(s string) {
		if strings.HasPrefix(s, "could not") {
			ferr = errors.New(s)
		}
	})
	a.emitTask(t.ID)
	return ferr
}

// ResolveThread marks a review thread of the task's PR resolved on GitHub.
func (a *App) ResolveThread(taskID, thread string) error {
	t, err := a.db.Task(taskID)
	if err != nil {
		return err
	}
	if t.PRNumber == 0 || t.PRState != "open" {
		return errors.New("the task has no open pull request")
	}
	if err := a.gh.Resolve(a.ctx, thread); err != nil {
		return err
	}
	a.collectFeedback(t)
	return nil
}

func (a *App) pollPR(t store.Task) {
	if t.Archived || t.PRNumber == 0 || t.PRState != "open" {
		return
	}
	p := a.projectOf(t)
	pr, err := a.gh.PRState(a.ctx, p.Repo, t.PRNumber)
	if err == nil {
		a.setPR(t.ID, pr.Labels, pr.Draft)
		a.setConflict(t.ID, pr.Conflicting)
	}
	if err != nil || pr.State == "open" || pr.State == "" {
		a.collectChecks(t)
		a.collectCopilot(t)
		a.collectFeedback(t)
		return
	}
	// The task stays in Tasks: it shows the PR's end, and the user archives it
	// (which stops its sessions). The PR is no longer open, so polling ends.
	_ = a.updateTask(t.ID, func(t *store.Task) error {
		t.PRState, t.MergeSHA = pr.State, pr.Merge
		return nil
	})
	// A Copilot step still waiting for a review or checks of a PR that ended
	// would wait for ever: it stops, like the user marking it done.
	if s := a.waitingCopilot(t.ID); s != nil {
		_ = a.SkipStep(s.ID, true)
	}
}

func refOf(t store.Task) string {
	if t.Issue != "" {
		return "#" + t.Issue
	}
	return "LOCAL " + t.Slug
}

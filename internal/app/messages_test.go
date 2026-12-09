package app

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"jockey/internal/settings"
	"jockey/internal/store"
)

// writeMessage writes a message file the way an agent does.
func writeMessage(t *testing.T, runDir, name, front, text string) string {
	t.Helper()
	dir := filepath.Join(runDir, messagesDir)
	os.MkdirAll(dir, 0o755)
	path := filepath.Join(dir, name)
	if err := os.WriteFile(path, []byte("---\n"+front+"\n---\n\n"+text+"\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	return path
}

// A task's message to a repository with no task in its family creates that
// sister task, with the message in its Queue; any sister writes to another,
// and creates one in any repository at any step of the work.
func TestSisterMessages(t *testing.T) {
	a, repo := newTestApp(t)
	other := filepath.Join(filepath.Dir(repo), "okai-tcp-server")
	os.MkdirAll(other, 0o755)
	run(t, other, "git", "init", "-q", "-b", "master")
	run(t, other, "git", "-c", "user.email=t@example.com", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "init")

	tv, _ := a.CreateTask("core", "", "pause ids end to end", "", false, nil)
	file := writeMessage(t, tv.RunDir, "to-okai.md", "to: okai-tcp-server", "Echo the pause id in the ack.")
	if m, _ := a.Message(tv.ID, file); m.Problem == "" {
		t.Fatalf("a repository without a project: %+v", m)
	}
	if err := a.SaveProject(settings.Project{ID: "okai", Name: "okai-tcp-server", Path: other, BaseBranch: "master"}); err != nil {
		t.Fatal(err)
	}
	m, err := a.Message(tv.ID, file)
	if err != nil || !m.Create || m.Project != "okai" || m.Step != 1 || m.Steps || m.ToName != "okai-tcp-server" {
		t.Fatalf("message: %+v, %v", m, err)
	}
	sisID, err := a.SendMessage(tv.ID, file, "Echo the pause id in the ack, as a u16.", true)
	if err != nil {
		t.Fatal(err)
	}
	sis, _ := a.GetTask(sisID)
	if sis.Project != "okai" || !sis.Sister || len(sis.Notes) != 1 || len(sis.Steps) != 0 {
		t.Fatalf("sister: %+v", sis)
	}
	if n := sis.Notes[0]; n.Kind != "message" || n.Sender != tv.ID || n.SenderName != "pony-core" || !n.Urgent || !strings.HasSuffix(n.Text, "as a u16.") {
		t.Fatalf("queued: %+v", n)
	}
	if m, _ := a.Message(tv.ID, file); m.State != "queued" || m.QueuedTo != sisID {
		t.Fatalf("after: %+v", m)
	}
	// Queued once only.
	if again, _ := a.SendMessage(tv.ID, file, "", false); again != sisID {
		t.Fatalf("again: %s", again)
	}
	if v, _ := a.GetTask(sisID); len(v.Notes) != 1 {
		t.Fatalf("queued twice: %+v", v.Notes)
	}
	// The sister writes back to the task that started the work.
	back := writeMessage(t, sis.RunDir, "to-core.md", "to: pony-core", "The ack carries the id.")
	if m, _ := a.Message(sisID, back); m.ToTask != tv.ID || m.Create {
		t.Fatalf("to the big sister: %+v", m)
	}
	if _, err := a.SendMessage(sisID, back, "", false); err != nil {
		t.Fatal(err)
	}
	if v, _ := a.GetTask(tv.ID); len(v.Notes) != 1 || v.Notes[0].SenderName != "okai-tcp-server" {
		t.Fatalf("big sister's queue: %+v", v.Notes)
	}
	// A follow-up in its own repository: the step after it.
	follow := writeMessage(t, sis.RunDir, "follow.md", "to: okai-tcp-server", "Drop the old ack.")
	m, _ = a.Message(sisID, follow)
	if !m.Create || m.Project != "okai" || m.Step != 2 || !m.Steps {
		t.Fatalf("follow-up: %+v", m)
	}
	followID, err := a.SendMessage(sisID, follow, "", false)
	if err != nil {
		t.Fatal(err)
	}
	if v, _ := a.GetTask(followID); v.Step != 2 || followID == sisID {
		t.Fatalf("follow-up task: %+v", v)
	}
	// The same repository at a step, or its first step.
	at2 := writeMessage(t, tv.RunDir, "at2.md", "to: okai-tcp-server\nstep: 2", "x")
	if m, _ := a.Message(tv.ID, at2); m.ToTask != followID {
		t.Fatalf("step 2: %+v", m)
	}
	first := writeMessage(t, tv.RunDir, "first.md", "to: okai-tcp-server", "x")
	if m, _ := a.Message(tv.ID, first); m.ToTask != sisID {
		t.Fatalf("no step: %+v", m)
	}
	// Any step in any repository, the task's own too.
	later := writeMessage(t, sis.RunDir, "later.md", "to: pony-core\nstep: 3", "Show the pause id.")
	if m, _ := a.Message(sisID, later); !m.Create || m.Project != "core" || m.Step != 3 {
		t.Fatalf("step 3: %+v", m)
	}
	self := writeMessage(t, tv.RunDir, "self.md", "to: pony-core\nstep: 1", "x")
	if m, _ := a.Message(tv.ID, self); m.Problem == "" {
		t.Fatalf("to itself: %+v", m)
	}
	ids := func(rs []SisterRef) (out []string) {
		for _, r := range rs {
			out = append(out, r.ID)
		}
		return
	}
	if v, _ := a.GetTask(tv.ID); !slices.Contains(ids(v.Sisters), sisID) || !slices.Contains(ids(v.Sisters), followID) || v.Step != 1 {
		t.Fatalf("the first task's sisters: %v, step %d", ids(v.Sisters), v.Step)
	}
	// Dismissed, then back.
	if err := a.DismissMessage(sisID, later, true); err != nil {
		t.Fatal(err)
	}
	if m, _ := a.Message(sisID, later); m.State != "dismissed" {
		t.Fatalf("dismissed: %+v", m)
	}
	a.DismissMessage(sisID, later, false)
	if m, _ := a.Message(sisID, later); m.State != "" {
		t.Fatalf("back: %+v", m)
	}
	// Outside the messages folder: refused.
	if _, err := a.Message(sisID, filepath.Join(sis.RunDir, "TASK.md")); err == nil {
		t.Fatal("read a file outside the messages folder")
	}
}

// A sister's steps name the messages folder; the big sister holds the
// family's todos and archives the family, a sister is set aside on its own.
func TestSisterFamily(t *testing.T) {
	a, _ := newTestApp(t)
	tv, _ := a.CreateTask("core", "", "end to end", "", false, nil)
	big, _ := a.db.Task(tv.ID)
	sis, err := a.createSister(big, "core", 2, "Drop the old field.")
	if err != nil {
		t.Fatal(err)
	}
	if a.bigSister(sis).ID != big.ID || a.stepOf(sis) != 2 {
		t.Fatalf("sister: %+v", sis)
	}
	spec := a.spec(launch{task: sis, proj: a.projectOf(sis), agent: agentFor(a.settings.Agents(), "impl"), step: store.Step{ID: sis.ID + "/impl-1", Key: "impl-1", N: 1}})
	all := strings.Join(spec.Args, " ")
	if !strings.Contains(all, filepath.Join(a.runDir(a.projectOf(sis), sis), messagesDir)) || !strings.Contains(all, "# Messages and sister tasks") || !slices.Contains(spec.Args, tv.RunDir) {
		t.Fatalf("sister spec: %v", spec.Args)
	}
	if owner, _ := a.todoOwner(sis.ID); owner != big.ID {
		t.Fatalf("todo owner: %s", owner)
	}
	if err := a.SetInactive(sis.ID, true); err != nil {
		t.Fatal(err)
	}
	if v, _ := a.GetTask(sis.ID); !v.Inactive || v.Archived {
		t.Fatalf("inactive: %+v", v.Task)
	}
	// Highlights: a task's and a step's, saved; archiving clears the task's.
	a.StarTask(big.ID, true)
	if _, err := a.StartStep(big.ID, "plan", "", 0); err != nil {
		t.Fatal(err)
	}
	waitFor(t, "plan", func() bool { return stepState(a, store.StepID(big.ID, "plan-1")) == store.Done })
	if err := a.StarStep(store.StepID(big.ID, "plan-1"), true); err != nil {
		t.Fatal(err)
	}
	if v, _ := a.GetTask(big.ID); !v.Starred || !v.Steps[0].Starred {
		t.Fatalf("starred: %v, step %v", v.Starred, v.Steps[0].Starred)
	}
	if err := a.ArchiveTask(big.ID); err != nil {
		t.Fatal(err)
	}
	if v, _ := a.GetTask(big.ID); v.Starred {
		t.Fatal("an archived task stayed highlighted")
	}
	if v, _ := a.GetTask(sis.ID); !v.Archived {
		t.Fatal("the big sister archived without its sister")
	}
	if err := a.RestoreTask(big.ID); err != nil {
		t.Fatal(err)
	}
	if v, _ := a.GetTask(sis.ID); v.Archived {
		t.Fatal("the sister stayed in the Archive")
	}
	// A sister alone archives alone.
	if err := a.ArchiveTask(sis.ID); err != nil {
		t.Fatal(err)
	}
	if v, _ := a.GetTask(big.ID); v.Archived {
		t.Fatal("a sister archived the big sister")
	}
}

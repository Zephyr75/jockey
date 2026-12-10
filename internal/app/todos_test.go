package app

import (
	"os"
	"path/filepath"
	"testing"

	"jockey/internal/store"
)

func TestRolloutTodosParse(t *testing.T) {
	body := "# Rollout\n\n- [ ] not a todo: outside the section\n\n## Todos\n\n### Step 1\n- [ ] 1. Deploy **infra** first\n- [x] 2) Run the migration\nsome text\n* [ ]   3a. Set `RETRY_BUDGET` in the config  \n\n## Notes\n- [ ] also not\n"
	got := rolloutTodos(body)
	if len(got) != 3 || got[0].Text != "Deploy **infra** first" || got[0].Num != "1" || got[1].Num != "2" || got[2].Num != "3a" || got[0].Done || !got[1].Done || got[2].Text != "Set `RETRY_BUDGET` in the config" || !got[0].Auto {
		t.Fatalf("%+v", got)
	}
}

// Without numbers from the agent, the todos are numbered in order.
func TestRolloutTodosGetNumbers(t *testing.T) {
	got := rolloutTodos("## Todos\n- [ ] Deploy\n- [ ] Merge\n")
	if len(got) != 2 || got[0].Num != "1" || got[1].Num != "2" {
		t.Fatalf("%+v", got)
	}
}

func TestMergeRolloutKeepsTicksAndYourTodos(t *testing.T) {
	old := []Todo{
		{ID: "u1", Text: "Call the partner"},
		{ID: "a1", Text: "Deploy infra first", Done: true, Urgent: true, Auto: true},
		{ID: "a2", Text: "Old item that is gone", Auto: true},
	}
	fresh := []Todo{{Text: "deploy  infra FIRST", Num: "2", Auto: true}, {Text: "Enable the flag", Num: "1", Auto: true}}
	got := mergeRollout(old, fresh)
	if len(got) != 3 || got[0].ID != "a1" || got[0].Num != "2" || !got[0].Done || !got[0].Urgent || got[1].Text != "Enable the flag" || got[1].ID == "" || got[1].Done || got[2].ID != "u1" {
		t.Fatalf("%+v", got)
	}
}

// Sister tasks share one list: the lists they kept of their own are folded
// into the family's, and a change is seen from every task.
func TestSisterTasksShareTodos(t *testing.T) {
	a, repo := newTestApp(t)
	main, _ := a.CreateTask("core", "", "end to end", "", false, nil)
	sis, _ := a.CreateTask("core", "", "follow-up", "", false, nil)
	_ = a.updateTask(sis.ID, func(x *store.Task) error { x.Sister = true; return nil })
	_ = repo
	// each had a list of its own
	_ = a.writeTodos(todosKey(main.ID), []Todo{{ID: "1", Text: "main one"}})
	_ = a.writeTodos(todosKey(sis.ID), []Todo{{ID: "2", Text: "sister one"}, {ID: "3", Text: "Main one"}})
	a.linkSister(main.ID, sis.ID)
	a.linkSister(sis.ID, main.ID)
	for _, id := range []string{sis.ID, main.ID} {
		ts := a.todosOf(id)
		if len(ts) != 2 || ts[0].Text != "main one" || ts[1].Text != "sister one" {
			t.Fatalf("%s sees %+v", id, ts)
		}
	}
	if len(a.readTodos(todosKey(sis.ID))) != 0 {
		t.Fatal("the sister's own list should be folded in")
	}
	// saved from the sister, seen from the task that started the work
	if err := a.SetTodos(sis.ID, []Todo{{ID: "4", Text: "shared", Done: true}}); err != nil {
		t.Fatal(err)
	}
	if ts := a.todosOf(main.ID); len(ts) != 1 || ts[0].Text != "shared" || !ts[0].Done {
		t.Fatalf("main sees %+v", ts)
	}
}

// A finished Rollout step puts its todos in the family's list.
func TestRolloutStepImportsTodos(t *testing.T) {
	a, _ := newTestApp(t)
	tv, _ := a.CreateTask("core", "", "roll out", "", false, nil)
	os.MkdirAll(tv.RunDir, 0o755)
	os.WriteFile(filepath.Join(tv.RunDir, "ROLLOUT.md"), []byte("---\nstatus: done\n---\n# Rollout\n\n## Todos\n\n- [ ] Deploy infra\n- [ ] Then merge core\n"), 0o644)
	s := store.Step{ID: store.StepID(tv.ID, "rollout-1"), TaskID: tv.ID, Key: "rollout-1", Agent: rolloutID, N: 1, Seq: 1, State: store.Done}
	_ = a.db.SaveStep(s)
	_ = a.SetTodos(tv.ID, []Todo{{ID: "u", Text: "mine"}})
	a.importRollout(a.mustTask(t, tv.ID), s, true)
	ts := a.todosOf(tv.ID)
	if len(ts) != 3 || ts[0].Text != "Deploy infra" || !ts[0].Auto || ts[2].Text != "mine" || ts[2].Auto {
		t.Fatalf("%+v", ts)
	}
}

// Selecting a task reads its Rollout report again when its todos changed, and
// only then: a Rollout todo you deleted stays deleted while the report is the same.
func TestReloadRolloutOnlyWhenChanged(t *testing.T) {
	a, _ := newTestApp(t)
	tv, _ := a.CreateTask("core", "", "roll out", "", false, nil)
	os.MkdirAll(tv.RunDir, 0o755)
	report := filepath.Join(tv.RunDir, "ROLLOUT.md")
	os.WriteFile(report, []byte("---\nstatus: done\n---\n## Todos\n\n- [ ] Deploy infra\n- [ ] Then merge core\n"), 0o644)
	s := store.Step{ID: store.StepID(tv.ID, "rollout-1"), TaskID: tv.ID, Key: "rollout-1", Agent: rolloutID, N: 1, Seq: 1, State: store.Done}
	_ = a.db.SaveStep(s)
	a.importRollout(a.mustTask(t, tv.ID), s, true)

	_ = a.SetTodos(tv.ID, a.todosOf(tv.ID)[1:]) // you delete "Deploy infra"
	a.ReloadRollout(tv.ID)
	if ts := a.todosOf(tv.ID); len(ts) != 1 || ts[0].Text != "Then merge core" {
		t.Fatalf("same report, deleted todo came back: %+v", ts)
	}

	os.WriteFile(report, []byte("---\nstatus: done\n---\n## Todos\n\n- [ ] Deploy infra\n- [ ] Then merge core\n- [ ] Check the dashboards\n"), 0o644)
	a.ReloadRollout(tv.ID)
	if ts := a.todosOf(tv.ID); len(ts) != 3 || ts[2].Text != "Check the dashboards" || ts[2].Num != "3" {
		t.Fatalf("edited report not read again: %+v", ts)
	}
}

func (a *App) mustTask(t *testing.T, id string) store.Task {
	t.Helper()
	x, err := a.db.Task(id)
	if err != nil {
		t.Fatal(err)
	}
	return x
}

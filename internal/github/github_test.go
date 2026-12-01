package github

import "testing"

func TestRunOf(t *testing.T) {
	for link, want := range map[string][2]string{
		"https://github.com/o/r/actions/runs/123/job/456": {"123", "456"},
		"https://github.com/o/r/actions/runs/123":         {"123", ""},
		"https://example.com/check/9":                     {"", ""},
	} {
		if run, job := RunOf(link); run != want[0] || job != want[1] {
			t.Errorf("RunOf(%q) = %q, %q", link, run, job)
		}
	}
}

func TestParseFeedback(t *testing.T) {
	out := `{"data":{"repository":{"pullRequest":{"headRefOid":"abc",
"reviewThreads":{"nodes":[
 {"id":"T1","isResolved":false,"isOutdated":true,"path":"a.py","line":null,"originalLine":12,
  "comments":{"nodes":[{"author":{"login":"ana"},"body":" Rename it ","url":"u1"},{"author":{"login":"bob"},"body":"agreed","url":"u2"}]}},
 {"id":"T2","isResolved":true,"resolvedBy":{"login":"Copilot"},"isOutdated":false,"path":"b.py","line":3,"originalLine":3,
  "comments":{"nodes":[{"author":{"login":"ana"},"body":"done","url":"u3"}]}}]},
"reviews":{"nodes":[
 {"id":"R1","author":{"login":"ana"},"body":"Please add a test","url":"u4","commit":{"oid":"abc"}},
 {"id":"R2","author":{"login":"ana"},"body":"old","url":"u5","commit":{"oid":"old"}},
 {"id":"R3","author":{"login":"copilot-pull-request-reviewer"},"body":"overview","url":"u6","commit":{"oid":"abc"}}]}}}}}`
	fs, err := parseFeedback(out)
	if err != nil {
		t.Fatal(err)
	}
	if len(fs) != 3 {
		t.Fatalf("got %d, want both threads and the review of the head commit: %+v", len(fs), fs)
	}
	if f := fs[0]; f.ID != "T1" || f.Line != 12 || !f.Outdated || f.Body != "Rename it" || len(f.Replies) != 1 || f.Replies[0].Author != "bob" {
		t.Errorf("thread = %+v", f)
	}
	if f := fs[1]; f.ID != "T2" || f.ResolvedBy != "Copilot" || fs[0].ResolvedBy != "" {
		t.Errorf("resolved thread = %+v", f)
	}
	if f := fs[2]; f.ID != "R1" || f.Path != "" || f.Body != "Please add a test" {
		t.Errorf("review = %+v", f)
	}
}

func TestParseOpenIssues(t *testing.T) {
	out := `[
 {"number":10,"title":"Old","updated_at":"2026-01-01T00:00:00Z","labels":[{"name":"bug"}],"assignees":[],"issue_field_values":[]},
 {"number":11,"title":"A PR","pull_request":{},"labels":[],"assignees":[]},
 {"number":12,"title":"Mine, low","labels":[],"assignees":[{"login":"Me"}],"issue_field_values":[{"issue_field_name":"Priority","single_select_option":{"name":"Low"}}]},
 {"number":13,"title":"Mine, urgent","labels":[{"name":"ble"},{"name":"bug"}],"assignees":[{"login":"me"}],"issue_field_values":[{"issue_field_name":"Priority","single_select_option":{"name":"Urgent"}}]},
 {"number":14,"title":"Other, high","labels":[],"assignees":[{"login":"ana"}],"issue_field_values":[{"issue_field_name":"priority","single_select_option":{"name":"High"}}]}]`
	is, err := parseOpenIssues(out, "o/r", "me")
	if err != nil {
		t.Fatal(err)
	}
	var got []int
	for _, i := range is {
		got = append(got, i.Number)
	}
	// Mine first (urgent, then low), then the others by priority, then newest; the PR is gone.
	if want := []int{13, 12, 14, 10}; len(got) != len(want) || got[0] != want[0] || got[1] != want[1] || got[2] != want[2] || got[3] != want[3] {
		t.Fatalf("order = %v, want %v", got, want)
	}
	if i := is[0]; !i.Mine || i.Repo != "o/r" || i.Priority != "Urgent" || len(i.Labels) != 2 || i.Labels[0] != "ble" {
		t.Errorf("first = %+v", i)
	}
	if i := is[3]; i.Mine || i.Updated != "2026-01-01T00:00:00Z" || i.Priority != "" || len(i.Labels) != 1 {
		t.Errorf("last = %+v", i)
	}
	if _, err := parseOpenIssues("not json", "o/r", "me"); err == nil {
		t.Error("bad JSON must fail")
	}
}

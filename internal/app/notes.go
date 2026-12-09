package app

import (
	"encoding/json"
	"errors"
)

// Note is an item of the task's Queue, waiting for a step: the user's comment
// on text selected in a diff (Changes) or a report, or a message another task
// of the family sent it (Kind "message": see messages.go). On a report, Path
// is the report's file, Kind is "report" and the lines are the paragraph's index.
type Note struct {
	ID         string `json:"id"`
	Kind       string `json:"kind,omitempty"`       // diff (or empty), report or message
	Sender     string `json:"sender,omitempty"`     // a message: the task that sent it
	SenderName string `json:"senderName,omitempty"` // a message: the repository of the task that sent it
	Urgent     bool   `json:"urgent,omitempty"`     // the Queue tab is red until a step starts on it
	Path       string `json:"path"`
	Side       string `json:"side"` // new or old: which line numbers From and To are
	From       int    `json:"from"`
	To         int    `json:"to"`
	Code       string `json:"code"`            // the lines it is about
	Quote      string `json:"quote,omitempty"` // the text selected
	Text       string `json:"text"`
}

func (a *App) notesOf(taskID string) []Note {
	ns := []Note{}
	if v, _ := a.db.Get("notes:" + taskID); v != "" {
		_ = json.Unmarshal([]byte(v), &ns)
	}
	return ns
}

// SetNotes saves the task's Queue (none: removes it).
func (a *App) SetNotes(taskID string, notes []Note) error {
	if _, err := a.db.Task(taskID); err != nil {
		return errors.New("no such task")
	}
	v := ""
	if len(notes) > 0 {
		b, err := json.Marshal(notes)
		if err != nil {
			return err
		}
		v = string(b)
	}
	if err := a.db.Set("notes:"+taskID, v); err != nil {
		return err
	}
	a.emitTask(taskID)
	return nil
}

package app

// Diagrams: agents draw them with the archify skill, as standalone HTML pages
// in the run directory named after their artifact (PLAN.html,
// IMPLEMENT-2-flow.html…), and embed them in it as ![title](PLAN.html).
// jockey serves them to its webview at /run/<task id>/<file>, sandboxed: an
// agent wrote them, so they get no network and no access to the app.

import (
	"bytes"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"

	"jockey/internal/store"
)

const diagramPrefix = "/run/"

// withTheme gives a page jockey's theme: archify's native diagrams read
// ?theme=, its explainer pages only data-theme on <html>.
func withTheme(b []byte, theme string) []byte {
	lower := bytes.ToLower(b)
	i := bytes.Index(lower, []byte("<html"))
	if i < 0 {
		return b
	}
	j := bytes.IndexByte(lower[i:], '>')
	if j < 0 || bytes.Contains(lower[i:i+j], []byte("data-theme")) {
		return b
	}
	at := i + len("<html")
	return slices.Concat(b[:at], []byte(` data-theme="`+theme+`"`), b[at:])
}

// presetAttr is the visual style archify writes on the page's <html> and its
// diagram's <svg>; its viewer reads it from there.
var presetAttr = regexp.MustCompile(`(<(?:html|svg)\b[^>]*?\sdata-preset=")[^"]*"`)

// withSignalFlow shows a page in archify's Signal Flow style, whichever the
// agent picked: the prompt asks for it, but agents mostly keep the classic
// default.
func withSignalFlow(b []byte) []byte {
	return presetAttr.ReplaceAll(b, []byte(`${1}signal-flow"`))
}

// embedFit lets an embedded page size its iframe to the diagram, so no empty
// band shows under it: the canvas is cut to the content with a small equal
// margin above and below, then its aspect ratio (an explainer page: its height) goes to
// jockey by postMessage, which works across the sandbox.
const embedFit = `<style>html[data-embed="true"] .diagram-container{padding:0!important}</style>
<script>(function(){
function trim(s,v){var t=Infinity,b=-Infinity;for(var i=0;i<s.children.length;i++){var r;try{r=s.children[i].getBBox()}catch(e){continue}
if(!r.width&&!r.height||r.width>=v.width*.95&&r.height>=v.height*.9)continue;t=Math.min(t,r.y);b=Math.max(b,r.y+r.height)}
if(b>t){var m=Math.min(32,t-v.y);s.setAttribute('viewBox',[v.x,t-m,v.width,Math.min(v.height,b-t+2*m)].join(' '))}}
function post(){var s=document.querySelector('.diagram-container svg'),v=s&&s.viewBox&&s.viewBox.baseVal;
if(v&&v.width&&v.height)trim(s,v);
parent.postMessage({jockeyDiagram:v&&v.width&&v.height?{ratio:v.width/v.height}:{height:document.documentElement.scrollHeight}},'*')}
addEventListener('load',post)})()</script>`

// diagramCSP keeps a page self-contained and away from the app, even when
// opened outside its sandboxed iframe.
const diagramCSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; " +
	"img-src data: blob:; font-src data:; media-src data: blob:; sandbox allow-scripts allow-downloads"

// RunFiles serves the diagrams to the webview, for Wails' asset server.
func (a *App) RunFiles() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == ghFilePath {
			a.serveGHFile(w, r)
			return
		}
		rest, ok := strings.CutPrefix(r.URL.Path, diagramPrefix)
		i := strings.LastIndex(rest, "/")
		if !ok || i < 0 || r.Method != http.MethodGet {
			http.NotFound(w, r)
			return
		}
		taskID, file := rest[:i], rest[i+1:]
		var t store.Task
		var err error
		if t, err = a.db.Task(taskID); err != nil || !strings.HasSuffix(file, ".html") || file != filepath.Base(file) || strings.HasPrefix(file, ".") {
			http.NotFound(w, r)
			return
		}
		b, err := os.ReadFile(filepath.Join(a.runDir(a.projectOf(t), t), file))
		if err != nil {
			http.NotFound(w, r)
			return
		}
		b = withSignalFlow(b)
		if th := r.URL.Query().Get("theme"); th == "dark" || th == "light" {
			b = withTheme(b, th)
		}
		if r.URL.Query().Get("embed") == "1" {
			b = append(b, embedFit...)
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Content-Security-Policy", diagramCSP)
		w.Header().Set("Cache-Control", "no-store")
		_, _ = w.Write(b)
	})
}

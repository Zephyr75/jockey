package app

import (
	"fmt"
	"regexp"
	"strings"
)

// A PR's description is written for GitHub, which renders some HTML in
// markdown; jockey's markdown leaves HTML out. prMarkdown turns what pull
// requests use into markdown: comments (the archify pack's metadata) go away,
// a <picture> with a dark and a light image becomes two images, each shown in
// its own theme (GitHub's #gh-dark-mode-only / #gh-light-mode-only fragments),
// and links, code, emphasis, line breaks and <details> become their markdown.
var (
	htmlComment = regexp.MustCompile(`(?s)<!--.*?-->`)
	pictureTag  = regexp.MustCompile(`(?is)<picture\b[^>]*>(.*?)</picture>`)
	sourceTag   = regexp.MustCompile(`(?is)<source\b[^>]*>`)
	htmlAttr    = regexp.MustCompile(`(?is)\b(src|srcset|alt|media|href)\s*=\s*"([^"]*)"`)
	anchorTag   = regexp.MustCompile(`(?is)<a\b[^>]*>(.*?)</a>`)
	codeSpan    = regexp.MustCompile(`(?is)<code>(.*?)</code>`)
	boldTag     = regexp.MustCompile(`(?is)<(b|strong)>(.*?)</(?:b|strong)>`)
	italicTag   = regexp.MustCompile(`(?is)<(i|em)>(.*?)</(?:i|em)>`)
	summaryTag  = regexp.MustCompile(`(?is)<summary>(.*?)</summary>`)
	headingTag  = regexp.MustCompile(`(?is)<h([1-6])[^>]*>(.*?)</h[1-6]>`)
	breakTag    = regexp.MustCompile(`(?i)<br\s*/?>`)
	ruleTag     = regexp.MustCompile(`(?i)<hr\s*/?>`)
	blockTag    = regexp.MustCompile(`(?i)</?(?:p|div|details|center)\b[^>]*>`)
	inlineTag   = regexp.MustCompile(`(?i)</?(?:span|sub|sup|kbd|ins|u)\b[^>]*>`)
)

func attrs(tag string) map[string]string {
	m := map[string]string{}
	for _, a := range htmlAttr.FindAllStringSubmatch(tag, -1) {
		if _, ok := m[strings.ToLower(a[1])]; !ok {
			m[strings.ToLower(a[1])] = a[2]
		}
	}
	return m
}

// firstURL is the first URL of a srcset ("url 2x, url2 3x").
func firstURL(srcset string) string {
	f := strings.Fields(strings.ReplaceAll(srcset, ",", " "))
	if len(f) == 0 {
		return ""
	}
	return f[0]
}

func pictureMarkdown(inner string) string {
	var dark, light string
	for _, s := range sourceTag.FindAllString(inner, -1) {
		a := attrs(s)
		media := strings.ToLower(a["media"])
		switch {
		case strings.Contains(media, "dark"):
			dark = firstURL(a["srcset"])
		case strings.Contains(media, "light"):
			light = firstURL(a["srcset"])
		}
	}
	img := attrs(imgTag.FindString(inner))
	if light == "" {
		light = img["src"]
	}
	alt := img["alt"]
	if alt == "" {
		alt = "image"
	}
	switch {
	case dark != "" && light != "":
		return fmt.Sprintf("![%s](%s#gh-light-mode-only)![%s](%s#gh-dark-mode-only)", alt, light, alt, dark)
	case light != "":
		return fmt.Sprintf("![%s](%s)", alt, light)
	case dark != "":
		return fmt.Sprintf("![%s](%s)", alt, dark)
	}
	return ""
}

func htmlToMarkdown(s string) string {
	s = htmlComment.ReplaceAllString(s, "")
	s = pictureTag.ReplaceAllStringFunc(s, func(m string) string {
		return pictureMarkdown(pictureTag.FindStringSubmatch(m)[1])
	})
	s = anchorTag.ReplaceAllStringFunc(s, func(m string) string {
		open := m[:strings.Index(m, ">")+1]
		href := attrs(open)["href"]
		text := strings.TrimSpace(anchorTag.FindStringSubmatch(m)[1])
		if href == "" {
			return text
		}
		return "[" + strings.Join(strings.Fields(text), " ") + "](" + href + ")"
	})
	s = codeSpan.ReplaceAllString(s, "`$1`")
	s = boldTag.ReplaceAllString(s, "**$2**")
	s = italicTag.ReplaceAllString(s, "*$2*")
	s = summaryTag.ReplaceAllString(s, "\n\n**$1**\n\n")
	s = headingTag.ReplaceAllStringFunc(s, func(m string) string {
		g := headingTag.FindStringSubmatch(m)
		return "\n\n" + strings.Repeat("#", int(g[1][0]-'0')) + " " + strings.TrimSpace(g[2]) + "\n\n"
	})
	s = breakTag.ReplaceAllString(s, "  \n")
	s = ruleTag.ReplaceAllString(s, "\n\n---\n\n")
	s = blockTag.ReplaceAllString(s, "\n\n")
	s = inlineTag.ReplaceAllString(s, "")
	return s
}

// prMarkdown applies htmlToMarkdown outside fenced code, then tidies the
// blank lines the removed tags leave.
func prMarkdown(md string) string {
	var out, text []string
	flush := func() {
		if len(text) > 0 {
			out = append(out, htmlToMarkdown(strings.Join(text, "\n")))
			text = nil
		}
	}
	fence := ""
	for _, l := range strings.Split(md, "\n") {
		t := strings.TrimSpace(l)
		switch {
		case fence != "":
			out = append(out, l)
			if strings.HasPrefix(t, fence) {
				fence = ""
			}
		case strings.HasPrefix(t, "```") || strings.HasPrefix(t, "~~~"):
			flush()
			fence = t[:3]
			out = append(out, l)
		default:
			text = append(text, l)
		}
	}
	flush()
	res := strings.Join(out, "\n")
	for strings.Contains(res, "\n\n\n") {
		res = strings.ReplaceAll(res, "\n\n\n", "\n\n")
	}
	return strings.TrimSpace(res)
}

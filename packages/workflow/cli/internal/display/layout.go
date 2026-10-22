package display

import (
	"strings"

	"github.com/charmbracelet/lipgloss"
)

const headerForeground = lipgloss.Color("#000000")

// Tab borders follow the lipgloss layout example: the active tab opens into the body below.
var (
	inactiveTabBorder = lipgloss.Border{
		Top: "─", Bottom: "─", Left: "│", Right: "│",
		TopLeft: "╭", TopRight: "╮", BottomLeft: "┴", BottomRight: "┴",
	}
	activeTabBorder = lipgloss.Border{
		Top: "─", Bottom: " ", Left: "│", Right: "│",
		TopLeft: "╭", TopRight: "╮", BottomLeft: "┘", BottomRight: "└",
	}
)

// layoutStyles style the full-screen chrome around the body.
type layoutStyles struct {
	window      lipgloss.Style
	header      lipgloss.Style
	activeTab   lipgloss.Style
	inactiveTab lipgloss.Style
	tabGap      lipgloss.Style
	tabs        lipgloss.Style
	body        lipgloss.Style
	footer      lipgloss.Style
}

func newLayoutStyles(renderer *lipgloss.Renderer, brand lipgloss.Color) layoutStyles {
	inverted := renderer.NewStyle().Bold(true).Foreground(headerForeground).Background(brand).Padding(1, 2)
	tab := renderer.NewStyle().Border(inactiveTabBorder, true).BorderForeground(brand).Padding(0, 1)
	return layoutStyles{
		window:      renderer.NewStyle().Border(lipgloss.RoundedBorder()).BorderForeground(brand),
		header:      inverted,
		activeTab:   tab.Border(activeTabBorder, true).Bold(true).Foreground(brand),
		inactiveTab: tab.Faint(true),
		tabGap:      tab.BorderTop(false).BorderLeft(false).BorderRight(false),
		tabs:        renderer.NewStyle().Padding(1, 2, 0),
		body:        renderer.NewStyle().Padding(1, 4),
		footer:      inverted,
	}
}

// chrome is what the screen shows around the body.
type chrome struct {
	title  string
	tabs   []string
	active int
	hint   string
}

// screenFrame is the chrome rendered for one window size.
type screenFrame struct {
	styles      layoutStyles
	innerWidth  int
	innerHeight int
	header      string
	tabs        string
	footer      string
}

func (s layoutStyles) frame(width, height int, content chrome) screenFrame {
	innerWidth := max(0, width-s.window.GetHorizontalFrameSize())
	return screenFrame{
		styles:      s,
		innerWidth:  innerWidth,
		innerHeight: max(0, height-s.window.GetVerticalFrameSize()),
		header:      s.header.Width(innerWidth).Render(content.title),
		tabs:        s.tabRow(innerWidth, content.tabs, content.active),
		footer:      s.footer.Width(innerWidth).Render(content.hint),
	}
}

func (s layoutStyles) tabRow(width int, titles []string, active int) string {
	tabs := make([]string, 0, len(titles))
	for index, title := range titles {
		style := s.inactiveTab
		if index == active {
			style = s.activeTab
		}
		tabs = append(tabs, style.Render(sanitize(title)))
	}
	row := lipgloss.JoinHorizontal(lipgloss.Top, tabs...)
	rowWidth := max(0, width-s.tabs.GetHorizontalPadding())
	gapWidth := max(0, rowWidth-lipgloss.Width(row)-s.tabGap.GetHorizontalPadding())
	row = lipgloss.JoinHorizontal(lipgloss.Bottom, row, s.tabGap.Render(strings.Repeat(" ", gapWidth)))
	return s.tabs.Render(lipgloss.NewStyle().MaxWidth(rowWidth).Render(row))
}

func (f screenFrame) bodyWidth() int {
	return max(0, f.innerWidth-f.styles.body.GetHorizontalFrameSize())
}

func (f screenFrame) bodyHeight() int {
	chromeHeight := lipgloss.Height(f.header) + lipgloss.Height(f.tabs) + lipgloss.Height(f.footer)
	return max(0, f.innerHeight-chromeHeight-f.styles.body.GetVerticalFrameSize())
}

// render places body between the chrome and frames the whole window.
func (f screenFrame) render(body string) string {
	width, height := f.bodyWidth(), f.bodyHeight()
	sizedBody := f.styles.body.Render(lipgloss.NewStyle().Width(width).Height(height).MaxWidth(width).MaxHeight(height).Render(body))
	content := lipgloss.JoinVertical(lipgloss.Left, f.header, f.tabs, sizedBody, f.footer)
	return f.styles.window.Width(f.innerWidth).Height(f.innerHeight).Render(content)
}

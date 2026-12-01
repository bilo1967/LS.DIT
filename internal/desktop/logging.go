package desktop

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/bilo1967/LS.DIT/internal/portable"
)

// LogService serializes optional panel-log persistence and session rotation.
// A missing logs directory disables file output without affecting the UI.
type LogService struct {
	store   *portable.Store
	mu      sync.Mutex
	role    string
	session string
	file    *os.File
}

// StartSession starts a file boundary when a role or connection session changes.
func (l *LogService) StartSession(role string) error {
	if role != "interpreter" && role != "room" {
		return errors.New("invalid log role")
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	if err := l.closeLocked(); err != nil {
		return err
	}
	l.role = role
	l.session = time.Now().Format("20060102-150405")
	return nil
}

// closeLocked releases the current log handle. The caller must hold l.mu.
func (l *LogService) closeLocked() error {
	if l.file == nil {
		return nil
	}
	err := l.file.Close()
	l.file = nil
	return err
}

// ServiceShutdown releases the log even if the user never starts another session.
func (l *LogService) ServiceShutdown() error {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.role = ""
	return l.closeLocked()
}

// openLocked allocates a unique filename without overwriting simultaneous sessions.
func (l *LogService) openLocked(dir string) error {
	base := l.session + "-" + l.role
	for i := 0; i < 1000; i++ {
		name := base + ".log"
		if i > 0 {
			name = fmt.Sprintf("%s-%03d.log", base, i)
		}
		file, err := os.OpenFile(filepath.Join(dir, name), os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
		if errors.Is(err, os.ErrExist) {
			continue
		}
		if err != nil {
			return err
		}
		l.file = file
		return nil
	}
	return errors.New("cannot allocate unique log filename")
}

// logField keeps each record on one line and truncates on a UTF-8 boundary.
func logField(value string) string {
	const limit = 200000
	if len(value) > limit {
		end := limit
		for end > 0 && !utf8.RuneStart(value[end]) {
			end--
		}
		value = value[:end]
	}
	return strings.NewReplacer("\r", "\\r", "\n", "\\n").Replace(value)
}

// AppendLog writes one panel entry, keeping verbose details alongside its message.
func (l *LogService) AppendLog(message, technical, level string) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.role == "" {
		return nil
	}
	dir, exists, err := l.store.ExistingDirectory("logs")
	if err != nil || !exists {
		return err
	}
	if l.file == nil {
		if err := l.openLocked(dir); err != nil {
			return err
		}
	}
	line := fmt.Sprintf("%s [%s] %s", time.Now().Format("2006-01-02 15:04:05.000"), logField(level), logField(message))
	if technical != "" {
		line += " | " + logField(technical)
	}
	_, err = l.file.WriteString(line + "\n")
	return err
}

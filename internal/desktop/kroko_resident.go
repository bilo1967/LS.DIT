package desktop

import (
	"context"
	"errors"

	"github.com/bilo1967/dit-asrlib/kroko"
)

// residentKrokoConfig contains the decoder settings, not the microphone or
// subtitle state. The key stays in memory and must never be logged.
type residentKrokoConfig struct {
	settings          kroko.Config
	modelID           string
	key               string
	words             kroko.HotWords
	parameters        string
	parametersPresent bool
}

func (c residentKrokoConfig) matches(other residentKrokoConfig) bool {
	return c.settings == other.settings && c.modelID == other.modelID &&
		c.key == other.key && c.parameters == other.parameters &&
		c.parametersPresent == other.parametersPresent && sameHotWords(c.words, other.words)
}

// residentKroko is accessed under the recognition slot. Its lifetime context
// is independent of individual Wails streams and can be canceled at shutdown.
type residentKroko struct {
	ctx         context.Context
	cancel      context.CancelFunc
	process     *kroko.Process
	config      residentKrokoConfig
	stopProcess context.CancelFunc
}

func newResidentKroko() *residentKroko {
	ctx, cancel := context.WithCancel(context.Background())
	return &residentKroko{ctx: ctx, cancel: cancel}
}

// acquire links cancellation to startup only. Once the model is ready,
// detaching the callback leaves it alive after the session is stopped.
func (r *residentKroko) acquire(session context.Context, cfg residentKrokoConfig, start func(context.Context) (*kroko.Process, error)) (*kroko.Process, bool, error) {
	if err := session.Err(); err != nil {
		return nil, false, err
	}
	if err := r.ctx.Err(); err != nil {
		return nil, false, err
	}
	if r.process != nil && r.config.matches(cfg) {
		return r.process, true, nil
	}
	r.discard()
	lifetime, cancel := context.WithCancel(r.ctx)
	detach := context.AfterFunc(session, cancel)
	process, err := start(lifetime)
	detached := detach()
	if err != nil {
		cancel()
		return nil, false, err
	}
	if !detached || session.Err() != nil || r.ctx.Err() != nil {
		cancel()
		process.Close()
		return nil, false, errors.New("Kroko startup cancelled")
	}
	r.process, r.config = process, cfg
	r.stopProcess = cancel
	return process, false, nil
}

func (r *residentKroko) discard() {
	if r.process != nil {
		r.stopProcess()
		r.process.Close()
		r.process = nil
		r.stopProcess = nil
		r.config = residentKrokoConfig{}
	}
}

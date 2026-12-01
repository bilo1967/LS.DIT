package main

import (
 "errors"
 "fmt"
 "math"
 "net/http"
 "os"
 "path/filepath"
 "sync"
 "time"

 "github.com/wailsapp/wails/v3/pkg/application"
)

const krokoSampleRate = 16000

// KrokoConfig exposes endpoint timing for experiments without recompilation.
type KrokoConfig struct {
 Model string `json:"model"`
 Rule1MinTrailingSilence float32 `json:"rule1MinTrailingSilence"`
 Rule2MinTrailingSilence float32 `json:"rule2MinTrailingSilence"`
 Rule3MinUtteranceLength float32 `json:"rule3MinUtteranceLength"`
}

func defaultKrokoConfig() KrokoConfig {
 return KrokoConfig{
  Model: "64",
  Rule1MinTrailingSilence: 0.25,
  Rule2MinTrailingSilence: 0.125,
  Rule3MinUtteranceLength: 10,
 }
}

func (cfg KrokoConfig) validate() error {
 values := []float32{cfg.Rule1MinTrailingSilence,cfg.Rule2MinTrailingSilence,cfg.Rule3MinUtteranceLength}
 for _, v := range values {
  if v <= 0 || v > 120 || math.IsNaN(float64(v)) || math.IsInf(float64(v), 0) {
   return errors.New("kroko.json: endpoint timing must be within (0, 120] seconds")
  }
 }
 _,err:=krokoModelForID(cfg.Model)
 return err
}

func loadKrokoConfig() (KrokoConfig, error) {
 cfg := defaultKrokoConfig()
 if err := readJSON("kroko.json", &cfg); err != nil { return cfg, err }
 return cfg, cfg.validate()
}

// LoadKroko exposes model selection and timing from kroko.json to Setup.
func (*ConfigService) LoadKroko() (KrokoConfig,error) { return loadKrokoConfig() }

// SaveKroko validates the selected model and all three endpoint settings.
func (*ConfigService) SaveKroko(cfg KrokoConfig) error {
 if err:=cfg.validate();err!=nil{return err}
 return saveJSON("kroko.json",cfg)
}


// Both Community and Pro run through the same local Kroko server.
// The Pro key is supplied only for licensed models.
func registerKrokoStream(app *application.App) {
 var exclusive sync.Mutex
 app.HandleStream("kroko-audio",func(conn *application.StreamConn) {
  exclusive.Lock()
  defer exclusive.Unlock()
  defer conn.Close()
  settings,err:=loadKrokoConfig()
  if err!=nil { _=conn.SendJSON(map[string]string{"type":"error","message":fmt.Sprintf("Configurazione Kroko: %v",err)});return }
  model,err:=krokoModelForID(settings.Model)
  if err!=nil {_=conn.SendJSON(map[string]string{"type":"error","message":err.Error()});return}
  binary,err:=os.Executable()
  if err!=nil {_=conn.SendJSON(map[string]string{"type":"error","message":err.Error()});return}
  base:=filepath.Dir(binary)
  start:=time.Now()
  progress:=func(phase string,bytes int64){
   _=conn.SendJSON(map[string]any{"type":"download","phase":phase,"model":model.Label,"bytes":bytes})
  }
  if !model.cached(base) {
   progress("start",0)
   client:=&http.Client{Timeout:20*time.Minute}
   err=downloadKrokoModel(conn.Context(),client,model.url(),model.path(base),model,func(bytes,total int64){progress("progress",bytes)})
   if err!=nil {_=conn.SendJSON(map[string]string{"type":"error","message":fmt.Sprintf("Download Kroko: %v",err)});return}
   progress("complete",0)
  } else {
   progress("cached",0)
  }
  progress("starting",0)
  process,err:=startKrokoProcess(conn.Context(),base,model,settings)
  if err!=nil {_=conn.SendJSON(map[string]string{"type":"error","message":fmt.Sprintf("Avvio Kroko: %v",err)});return}
  defer process.close()
  progress("connected",0)
  if err=runKrokoAudio(conn,process,model,time.Since(start).Milliseconds());err!=nil{
   _=conn.SendJSON(map[string]string{"type":"error","message":fmt.Sprintf("Kroko: %v",err)})
  }
 })
}

package main

import (
 "errors"
 "fmt"
 "os"
 "path/filepath"
 "strings"
 "sync"
 "time"
)

// LogService writes panel entries only when the portable logs/ directory exists.
type LogService struct {
 mu sync.Mutex
 role string
 session string
 file *os.File
}

func existingPortableDirectory(name string) (string,bool,error) {
 exe,err:=os.Executable()
 if err!=nil {return "",false,err}
 dir:=filepath.Join(filepath.Dir(exe),name)
 st,err:=os.Stat(dir)
 if errors.Is(err,os.ErrNotExist) {return "",false,nil}
 if err!=nil{return "",false,err}
 if !st.IsDir(){return "",false,fmt.Errorf("%s is not a directory",dir)}
 return dir,true,nil
}

// StartSession rotates the log; selecting a role and starting a new connection
// both provide useful session boundaries.
func (l *LogService) StartSession(role string) error {
 if role!="interpreter" && role!="room" {return fmt.Errorf("invalid log role")}
 l.mu.Lock()
 defer l.mu.Unlock()
 if l.file!=nil { _=l.file.Close();l.file=nil }
 l.role=role
 l.session=time.Now().Format("20060102-150405")
 return nil
}

func (l *LogService) AppendLog(message,technical,level string) error {
 l.mu.Lock()
 defer l.mu.Unlock()
 if l.role=="" {return nil}
 dir,exists,err:=existingPortableDirectory("logs")
 if err!=nil || !exists {return err}
 if l.file==nil {
  base:=l.session+"-"+l.role
  for i:=0;i<1000;i++ {
   name:=base+".log"
   if i>0 {name=fmt.Sprintf("%s-%03d.log",base,i)}
   f,e:=os.OpenFile(filepath.Join(dir,name),os.O_WRONLY|os.O_CREATE|os.O_EXCL,0600)
   if errors.Is(e,os.ErrExist){continue}
   if e!=nil{return e}
   l.file=f
   break
  }
  if l.file==nil{return fmt.Errorf("cannot allocate unique log filename")}
 }
 message=strings.ReplaceAll(strings.ReplaceAll(message,"\r","\\r"),"\n","\\n")
 technical=strings.ReplaceAll(strings.ReplaceAll(technical,"\r","\\r"),"\n","\\n")
 if len(message)>200000 {message=message[:200000]}
 if len(technical)>200000 {technical=technical[:200000]}
 line:=fmt.Sprintf("%s [%s] %s",time.Now().Format("2006-01-02 15:04:05.000"),level,message)
 if technical!="" {line+=" | "+technical}
 _,err=l.file.WriteString(line+"\n")
 return err
}

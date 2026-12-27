// Windows presentation shell. The Rust executable owns every launcher operation.
using System;
using System.IO;
using System.Linq;
using System.Drawing;
using System.Diagnostics;
using System.Windows.Forms;
using System.Collections.Generic;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using System.Runtime.InteropServices;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

sealed class Window : Form {
    const string page = "https://clear.local/index.html";
    readonly WebView2 view = new WebView2();
    readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = 16777216 };
    readonly string ui;
    readonly string repo, cli, root;
    readonly Dictionary<string,string> folders = new Dictionary<string,string>();
    readonly HashSet<string> selected = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
    readonly HashSet<int> jobs = new HashSet<int>();
    readonly object gate = new object();
    readonly List<object> queue = new List<object>();
    readonly Timer pump = new Timer { Interval = 80 };
    bool ready, mutating;
    Process discovery;

    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr value);
    [STAThread] static void Main() {
        try {
            SetProcessDpiAwarenessContext(new IntPtr(-4));
            Application.EnableVisualStyles();
            Application.Run(new Window());
        } catch (Exception e) { MessageBox.Show(e.Message,"Clear Launcher"); }
    }
    Window() {
#if BUNDLED
        repo = ui = AppDomain.CurrentDomain.BaseDirectory;
        cli = Path.Combine(repo, "clear-launcher.exe");
        root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "clear-launcher");
#else
        ui = Path.GetFullPath(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, ".."));
        repo = Path.GetDirectoryName(ui);
        cli = Path.Combine(repo, @"build\target\release\clear-launcher.exe");
        string dir = Field(Path.Combine(repo,"settings.yml"),"windows");
        root = Path.GetFullPath(Environment.ExpandEnvironmentVariables(dir == "" ? @"%APPDATA%\clear-launcher" : dir));
#endif
        Text = "Clear Launcher";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Color.FromArgb(18,23,31);
        FormBorderStyle = FormBorderStyle.None;
        double scale;
        using (Graphics g = CreateGraphics()) scale = g.DpiX / 96.0;
        Rectangle area = Screen.FromControl(this).WorkingArea;
        MinimumSize = new Size(Math.Min(area.Width,(int)(880*scale)),Math.Min(area.Height,(int)(525*scale)));
        Size = new Size(Math.Min(area.Width,(int)(1210*scale)), Math.Min(area.Height,(int)(704*scale)));
        Padding = new Padding(2);
        view.Dock = DockStyle.Fill;
        view.DefaultBackgroundColor = BackColor;
        view.AllowExternalDrop = false;
        Controls.Add(view);
        Shown += Init;
        pump.Tick += delegate {
            object[] batch;
            lock(gate){ if(queue.Count==0) return; batch=queue.ToArray(); queue.Clear(); }
            Send(new {type="events", data=batch});
        };
        FormClosing += delegate(object o, FormClosingEventArgs e) {
            if(jobs.Count>0 && MessageBox.Show("Hay procesos activos. Si cierras la interfaz, perderás el seguimiento de esas tareas. ¿Cerrar de todos modos?",Text,MessageBoxButtons.YesNo,MessageBoxIcon.Question)!=DialogResult.Yes) e.Cancel=true;
            if (!e.Cancel) StopDiscovery();
        };
    }
    protected override void WndProc(ref Message m) {
        base.WndProc(ref m);
        if(m.Msg==0x84 && WindowState==FormWindowState.Normal) {
            Point p=PointToClient(Cursor.Position);
            int x=p.X<9 ? 0 : p.X>=Width-9 ? 2:1, y=p.Y<9 ? 0:p.Y>=Height-9?2:1;
            int hit=new int[]{13,12,14,10,1,11,16,15,17}[3*y+x];
            if(hit!=1) m.Result=(IntPtr)hit;
        }
    }
    async void Init(object sender, EventArgs args) {
        try {
            var env=await CoreWebView2Environment.CreateAsync(null,Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"ClearLauncherUI","WebView"));
            await view.EnsureCoreWebView2Async(env);
            var w=view.CoreWebView2;
            w.Settings.IsNonClientRegionSupportEnabled=true;
            w.Settings.AreDefaultContextMenusEnabled=false;
            w.Settings.AreBrowserAcceleratorKeysEnabled=false;
            w.Settings.IsZoomControlEnabled=false;
            w.Settings.AreDevToolsEnabled=false;
            w.Settings.IsStatusBarEnabled=false;
            w.Settings.AreHostObjectsAllowed=false;
            w.SetVirtualHostNameToFolderMapping("clear.local", Path.Combine(ui,"web"),CoreWebView2HostResourceAccessKind.Deny);
            w.NavigationStarting += (s,e)=>{e.Cancel=e.Uri!=page;};
            w.NewWindowRequested += (s,e)=>{e.Handled=true;};
            w.WebMessageReceived += (s,e)=>{
                if(e.Source!=page) return;
                try { MessageFrom(json.Deserialize<Request>(e.WebMessageAsJson)); }
                catch(Exception err){Send(new{type="error",message=err.Message});}
            };
            ready=true;
            pump.Start();
            w.Navigate(page);
        } catch(Exception e){MessageBox.Show(e.ToString(),Text); Close();}
    }
    public class Request {
        public string type {get;set;} public string key {get;set;} public string cwd {get;set;}
        public string[] args {get;set;}
        public int id {get;set;}
    }
    void Send(object obj) {
        if(ready && !IsDisposed) view.CoreWebView2.PostWebMessageAsJson(json.Serialize(obj));
    }
    void MessageFrom(Request m) {
        switch(m.type) {
            case "close": Close(); break;
            case "min": WindowState=FormWindowState.Minimized; break;
            case "max":
                MaximizedBounds=Screen.FromControl(this).WorkingArea;
                WindowState=WindowState==FormWindowState.Maximized?FormWindowState.Normal:FormWindowState.Maximized; break;
            case "sync": Snapshot(); break;
            case "stopDiscovery": StopDiscovery(); break;
            case "folder":
                string path;
                if(!folders.TryGetValue(m.key,out path) || !Directory.Exists(path)) throw new Exception("La carpeta aún no existe.");
                Process.Start(new ProcessStartInfo("explorer.exe",Quote(path)){UseShellExecute=false}); break;
            case "pick":
                using(var dialog = new OpenFileDialog{Filter="Proyecto de mod|mod.yml",Title="Selecciona el archivo mod.yml",RestoreDirectory=true}){
                    if(dialog.ShowDialog(this)==DialogResult.OK) {
                        string dir=Path.GetDirectoryName(dialog.FileName);
                        selected.Add(dir);
                        Send(new {type="picked",path=dir});
                    }
                } break;
            case "run":
                try{ StartJob(m); }
                catch(Exception e){Send(new{type="events",data=new[]{new{id=m.id,code=-1,error=e.Message}}});} break;
        }
    }
    // The UI reads only simple fields emitted by the CLI. Never rewrite its YAML.
    static string Field(string file,string key) {
        if(!File.Exists(file))return "";
        foreach(string line in File.ReadLines(file).Take(100)){
            string s=line.TrimStart();
            if(s.StartsWith(key+":",StringComparison.Ordinal)){
                string value=s.Substring(key.Length+1).Trim();
                if(value.StartsWith("\"") && value.EndsWith("\"")) return new JavaScriptSerializer().Deserialize<string>(value);
                return value.Split(new[]{" #"},StringSplitOptions.None)[0].Trim().Trim('\'');
            }
        }
        return "";
    }
    static IEnumerable<string> Dirs(string path) {
        return Directory.Exists(path)? Directory.EnumerateDirectories(path).Where(p=>(File.GetAttributes(p)&FileAttributes.ReparsePoint)==0):Enumerable.Empty<string>();
    }
    void Snapshot(){
        var games=new List<object>();
        var projects=new List<object>();
        folders.Clear();
        folders["root"]=root;
        folders["repo"]=repo;
        string config=Path.Combine(root,"config.yml");
        string configured=Field(config,"mods_folder");
        string mods=Path.GetFullPath(Path.Combine(root,configured==""?"mods":configured));
        folders["mods"]=mods;
        foreach(string parent in Dirs(Path.Combine(root,"versions"))) foreach(string path in Dirs(parent)){
            string alias=Path.GetFileName(path),version=Path.GetFileName(parent), key="game/"+version+"/"+alias;
            string profile=Path.Combine(path,alias+".json");
            string fabric=Field(Path.Combine(path,"remote.yml"),"fabric");
            if(fabric=="" && File.Exists(profile)){
                var match=Regex.Match(File.ReadAllText(profile),@"net\.fabricmc:fabric-loader:([^""\s]+)");
                if(match.Success) fabric=match.Groups[1].Value;
            }
            folders[key]=path;
            folders[key+"/mods"]=Path.Combine(path,"mods");
            games.Add(new{key,version,alias,fabric,complete=File.Exists(profile)&&File.Exists(Path.Combine(path,alias+".jar"))});
        }
        foreach(string path in Dirs(mods)){
            string file=Path.Combine(path,"mod.yml");
            if(!File.Exists(file))continue;
            string name=Path.GetFileName(path);
            folders["mod/"+name]=path;
            projects.Add(new{name,version=Field(file,"version"),build=Field(file,"build")});
        }
        Send(new{type="state",games,projects,root,mods,cli,available=File.Exists(cli),user=Environment.UserName,link=Field(config,"path"),editor=Field(config,"editor")});
    }
    // Windows CRT quoting, including backslashes immediately before quotes.
    static string Quote(string s){
        var b=new StringBuilder("\"");
        int n=0;
        foreach(char c in s){
            if(c=='\\'){n++;continue;}
            b.Append('\\',c=='"'?2*n+1:n).Append(c); n=0;
        }
        return b.Append('\\',n*2).Append('"').ToString();
    }
    static readonly string[] verbs={"versions","install","run","configure-path","unset-path","--help"};
    static readonly string[] mods={"create mod","build mod","install mod","clone mod","test mod","search mod","download mod","list mods","uninstall mod"};
    void StopDiscovery() {
        Process process=discovery;
        discovery=null;
        if(process!=null) {
            try { if (!process.HasExited) process.Kill(); }
            catch(InvalidOperationException) { }
        }
    }
    void StartJob(Request m) {
        string[] a=m.args;
        if(a==null || a.Length<1 || a.Length>16 || a.Any(t=>String.IsNullOrEmpty(t)||t.Length>2048||t.Any(Char.IsControl)))throw new Exception("Parámetros no válidos.");
        string op=String.Join(" ",a.Take(2));
        bool watch=a.SequenceEqual(new[]{"discover","--json","--watch"});
        if(!watch && a[0]!="preview" && !verbs.Contains(a[0]) && !mods.Contains(op))throw new Exception("Comando no disponible.");
        if(!File.Exists(cli))throw new Exception("No se encontró el ejecutable de Rust en "+cli);
        string cwd=repo;
        if(!String.IsNullOrEmpty(m.cwd)){
            if(!selected.Contains(m.cwd)||!new[]{"build mod","install mod","test mod"}.Contains(op)||!File.Exists(Path.Combine(m.cwd,"mod.yml"))) throw new Exception("Selecciona el mod.yml del proyecto.");
            cwd=m.cwd;
        }
        if(a[0]=="clone" && (a.Length!=3 || a[2].StartsWith("-") || a[2].Contains("::")))throw new Exception("Usa una URL de Git válida.");
        bool writes=!(watch||a[0]=="preview"||a[0]=="versions"||a[0]=="--help"||op=="list mods"||op=="search mod");
        if((writes && mutating)||jobs.Contains(m.id)) throw new Exception("Hay otra tarea activa.");
        var start=new ProcessStartInfo(cli,String.Join(" ",a.Select(Quote))){
            UseShellExecute=false,WorkingDirectory=cwd,RedirectStandardOutput=true,RedirectStandardError=true,
            CreateNoWindow=true, StandardOutputEncoding=Encoding.UTF8,StandardErrorEncoding=Encoding.UTF8
        };
        var proc=new Process{StartInfo=start};
        proc.OutputDataReceived+=(s,e)=>Line(m.id,e.Data,false);
        proc.ErrorDataReceived+=(s,e)=>Line(m.id,e.Data,true);
        if(watch) StopDiscovery();
        proc.Start();
        if(watch) discovery=proc;
        else jobs.Add(m.id); if(writes)mutating=true;
        proc.BeginOutputReadLine(); proc.BeginErrorReadLine();
        System.Threading.Tasks.Task.Run(delegate {
            proc.WaitForExit();
            int code=proc.ExitCode;
            proc.Dispose();
            if(IsDisposed||!IsHandleCreated)return;
            BeginInvoke((Action)delegate{
                if(watch && discovery==proc) discovery=null;
                jobs.Remove(m.id); if(writes)mutating=false;
                lock(gate)queue.Add(new{id=m.id,code});
            });
        });
    }
    void Line(int id,string line,bool stderr){
        if(line==null)return;
        lock(gate) queue.Add(new{id,line=line.Length>524288?line.Substring(0,524288):line,stderr});
    }
}

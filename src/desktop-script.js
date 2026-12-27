// Script que se ejecuta en el escritorio de Windows. Lee request.json, realiza
// las acciones pedidas y deja image y result.json. Compatible con PowerShell 5.1.
export const DESKTOP_SCRIPT = `$ErrorActionPreference='Stop'
$d=$PSScriptRoot
$r=@{}
try{
  $q=[IO.File]::ReadAllText((Join-Path $d 'request.json'))|ConvertFrom-Json
  Add-Type -AssemblyName System.Drawing,System.Windows.Forms
  Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public class WbWindow { public IntPtr Handle; public IntPtr Owner; public uint Pid; public string Title; public string Class; public bool Minimized; public bool Enabled; public int Left, Top, Right, Bottom; public long Area; }
public static class WbNative {
  [StructLayout(LayoutKind.Sequential)] struct RECT { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] struct POINT { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx, dy; public uint data, flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort vk, scan; public uint flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Explicit)] struct UNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public UNION u; }
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc p, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int size);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint f);
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(POINT p);
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint a, uint b, bool attach);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [DllImport("user32.dll", SetLastError=true)] static extern uint SendInput(uint n, INPUT[] i, int size);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr dc, uint flags);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  public static void DpiAware() {
    try { if (SetThreadDpiAwarenessContext(new IntPtr(-4)) != IntPtr.Zero) return; } catch (EntryPointNotFoundException) { }
    SetProcessDPIAware();
  }
  public static List<WbWindow> List() {
    var found = new List<WbWindow>();
    EnumWindows(delegate(IntPtr h, IntPtr l) {
      int cloaked;
      if (!IsWindowVisible(h) || (GetWindowLong(h, -20) & 0x20) != 0) return true;
      if (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true;
      RECT r; GetWindowRect(h, out r);
      if (r.Right - r.Left < 8 || r.Bottom - r.Top < 8) return true;
      uint pid; GetWindowThreadProcessId(h, out pid);
      var s = new StringBuilder(512); GetWindowText(h, s, 512);
      var c = new StringBuilder(256); GetClassName(h, c, 256);
      found.Add(new WbWindow { Handle = h, Owner = GetAncestor(h, 3), Pid = pid, Title = s.ToString(), Class = c.ToString(), Minimized = IsIconic(h), Enabled = IsWindowEnabled(h),
        Left = r.Left, Top = r.Top, Right = r.Right, Bottom = r.Bottom, Area = (long)(r.Right - r.Left) * (r.Bottom - r.Top) });
      return true;
    }, IntPtr.Zero);
    return found;
  }
  public static IntPtr RootAt(int x, int y) { return GetAncestor(WindowFromPoint(new POINT { X = x, Y = y }), 2); }
  public static void Activate(IntPtr h) {
    uint pid; uint me = GetCurrentThreadId();
    uint other = GetWindowThreadProcessId(GetForegroundWindow(), out pid);
    bool joined = other != 0 && other != me && AttachThreadInput(me, other, true);
    try { SetForegroundWindow(h); } finally { if (joined) AttachThreadInput(me, other, false); }
  }
  static void Send(INPUT i) {
    if (SendInput(1, new INPUT[] { i }, Marshal.SizeOf(typeof(INPUT))) != 1) throw new Exception("Windows rechazó la entrada.");
  }
  public static void Mouse(uint flags, int data) {
    var i = new INPUT { type = 0 }; i.u.mi.flags = flags; i.u.mi.data = unchecked((uint)data); Send(i);
  }
  public static void Key(int vk, bool up) {
    uint f = up ? 2u : 0u;
    if ((vk >= 0x21 && vk <= 0x28) || vk == 0x2D || vk == 0x2E) f |= 1;
    var i = new INPUT { type = 1 }; i.u.ki.vk = (ushort)vk; i.u.ki.flags = f; Send(i);
  }
  public static void Unicode(char c) {
    foreach (uint f in new uint[] { 4, 6 }) { var i = new INPUT { type = 1 }; i.u.ki.scan = c; i.u.ki.flags = f; Send(i); }
  }
}
'@
  [WbNative]::DpiAware()

  # Ventanas de la app, de arriba abajo.
  function Get-AppWindows{
    $all=@([WbNative]::List())
    if($q.mode -eq 'job'){
      $procs=@(Get-CimInstance Win32_Process)
      $ids=New-Object 'Collections.Generic.HashSet[uint32]'
      $null=$ids.Add([uint32]$q.pid)
      do{
        $before=$ids.Count
        foreach($p in $procs){if($ids.Contains([uint32]$p.ParentProcessId)){$null=$ids.Add([uint32]$p.ProcessId)}}
      }while($ids.Count -gt $before)
      return @($all|Where-Object{$ids.Contains($_.Pid)})
    }
    if(-not $script:main){
      $script:main=$all|Where-Object{$_.Title.IndexOf($q.title,[StringComparison]::OrdinalIgnoreCase) -ge 0}|Sort-Object Minimized,@{Expression='Area';Descending=$true}|Select-Object -First 1
    }
    if(-not $script:main){return @()}
    $m=$script:main
    return @($all|Where-Object{$_.Handle -eq $m.Handle -or $_.Owner -eq $m.Handle -or ($_.Class -eq '#32768' -and $_.Pid -eq $m.Pid)})
  }
  function Wait-AppWindows($seconds){
    $limit=(Get-Date).AddSeconds($seconds)
    while($true){
      $w=@(Get-AppWindows)
      if($w.Count){
        $open=@($w|Where-Object{-not $_.Minimized})
        if($open.Count){return $open}
        $null=[WbNative]::ShowWindow($w[0].Handle,9)
      }
      if((Get-Date) -gt $limit){return @()}
      Start-Sleep -Milliseconds 400
    }
  }
  function Get-View($w){
    if($q.mode -eq 'screen'){
      $b=[Windows.Forms.SystemInformation]::VirtualScreen
      $v=@{left=$b.Left;top=$b.Top;width=$b.Width;height=$b.Height}
    }else{
      $left=($w|Measure-Object Left -Minimum).Minimum
      $top=($w|Measure-Object Top -Minimum).Minimum
      $v=@{left=[int]$left;top=[int]$top;width=[int](($w|Measure-Object Right -Maximum).Maximum-$left);height=[int](($w|Measure-Object Bottom -Maximum).Maximum-$top)}
    }
    $v.scale=[Math]::Min(1.0,1568/[Math]::Max($v.width,$v.height))
    $v.iw=[Math]::Max(1,[int]($v.width*$v.scale))
    $v.ih=[Math]::Max(1,[int]($v.height*$v.scale))
    return $v
  }

  # Antes de cada entrada se comprueba que la recibirá la app y no otra ventana.
  function Assert-Focus{
    if($script:handles -notcontains [WbNative]::GetForegroundWindow()){throw 'La app perdió el foco; no se envió nada a la otra ventana.'}
  }
  function Move-To($x,$y){
    $px=[int]($view.left+$x/$view.scale)
    $py=[int]($view.top+$y/$view.scale)
    if($script:handles -notcontains [WbNative]::RootAt($px,$py)){throw "El punto $x,$y no pertenece a la app o lo tapa otra ventana."}
    $null=[WbNative]::SetCursorPos($px,$py)
    Start-Sleep -Milliseconds 60
  }
  function Invoke-Action($a){
    if($a.type -eq 'wait'){Start-Sleep -Milliseconds $a.ms;return}
    $script:handles=@(Get-AppWindows|ForEach-Object{$_.Handle})
    Assert-Focus
    switch($a.type){
      'click'{
        Move-To $a.x $a.y
        $f=switch($a.button){'right'{8,16}'middle'{32,64}default{2,4}}
        for($i=0;$i -lt $a.count;$i++){[WbNative]::Mouse($f[0],0);[WbNative]::Mouse($f[1],0);Start-Sleep -Milliseconds 50}
      }
      'scroll'{Move-To $a.x $a.y;[WbNative]::Mouse(0x800,-120*$a.amount)}
      'drag'{
        Move-To $a.to_x $a.to_y
        Move-To $a.x $a.y
        [WbNative]::Mouse(2,0)
        try{for($i=1;$i -le 10;$i++){Move-To ($a.x+($a.to_x-$a.x)*$i/10) ($a.y+($a.to_y-$a.y)*$i/10)}}finally{[WbNative]::Mouse(4,0)}
      }
      'key'{
        $down=New-Object Collections.ArrayList
        try{foreach($k in $a.codes){[WbNative]::Key($k,$false);$null=$down.Add($k)}}
        finally{$down.Reverse();foreach($k in $down){[WbNative]::Key($k,$true)}}
      }
      'type'{
        $n=0
        foreach($c in $a.text.ToCharArray()){
          Assert-Focus
          if($c -eq [char]10){[WbNative]::Key(13,$false);[WbNative]::Key(13,$true)}
          elseif($c -eq [char]9){[WbNative]::Key(9,$false);[WbNative]::Key(9,$true)}
          elseif($c -ne [char]13){[WbNative]::Unicode($c)}
          if((++$n % 10) -eq 0){Start-Sleep -Milliseconds 10}
        }
      }
    }
    Start-Sleep -Milliseconds 150
  }

  $w=@()
  if($q.mode -ne 'screen'){
    $w=@(Wait-AppWindows 10)
    if(-not $w.Count){throw 'No se encontró ninguna ventana visible.'}
  }
  $acted=$false
  if($q.actions){
    $view=Get-View $w
    if($q.width -and ($q.width -ne $view.iw -or $q.height -ne $view.ih)){throw "La ventana cambió: ahora la imagen sería de $($view.iw)x$($view.ih). Haz otra captura."}
    if(@($w|ForEach-Object{$_.Handle}) -notcontains [WbNative]::GetForegroundWindow()){
      $target=$w|Where-Object{$_.Enabled}|Select-Object -First 1
      if(-not $target){$target=$w[0]}
      [WbNative]::Activate($target.Handle)
      Start-Sleep -Milliseconds 300
    }
    $i=0
    foreach($a in $q.actions){
      $i++
      try{Invoke-Action $a}catch{throw "Acción $i ($($a.type)): $($_.Exception.Message) Se completaron $($i-1)."}
    }
    $acted=$true
    Start-Sleep -Milliseconds 500
    $w=@(Wait-AppWindows 2)
  }

  if($acted -and -not $w.Count){$r.title='La app ya no tiene ventanas abiertas'}else{
    $view=Get-View $w
    $bmp=New-Object Drawing.Bitmap $view.width,$view.height
    $g=[Drawing.Graphics]::FromImage($bmp)
    if($q.mode -eq 'screen'){
      $g.CopyFromScreen($view.left,$view.top,0,0,$bmp.Size)
      $r.title='Pantalla completa'
    }else{
      $drawn=0
      for($i=$w.Count-1;$i -ge 0;$i--){
        $x=$w[$i]
        $one=New-Object Drawing.Bitmap ($x.Right-$x.Left),($x.Bottom-$x.Top)
        $og=[Drawing.Graphics]::FromImage($one)
        $dc=$og.GetHdc()
        $ok=[WbNative]::PrintWindow($x.Handle,$dc,2)
        $og.ReleaseHdc($dc)
        $og.Dispose()
        if($ok){$g.DrawImage($one,[int]($x.Left-$view.left),[int]($x.Top-$view.top),$one.Width,$one.Height);$drawn++}
        $one.Dispose()
      }
      if(-not $drawn){throw 'Windows no permitió capturar la ventana.'}
      $r.title=(@($w|Where-Object{$_.Title}|ForEach-Object{$_.Title}) -join ' | ')
    }
    $g.Dispose()
    if($view.scale -lt 1){
      $small=New-Object Drawing.Bitmap $bmp,$view.iw,$view.ih
      $bmp.Dispose()
      $bmp=$small
    }
    $r.width=$view.iw
    $r.height=$view.ih
    $img=Join-Path $d 'image'
    $r.mime='image/png'
    $bmp.Save($img,[Drawing.Imaging.ImageFormat]::Png)
    if((Get-Item -LiteralPath $img).Length -gt 2MB){
      $r.mime='image/jpeg'
      $bmp.Save($img,[Drawing.Imaging.ImageFormat]::Jpeg)
    }
    $bmp.Dispose()
  }
}catch{$r.error="$($_.Exception.Message)"}
[IO.File]::WriteAllText((Join-Path $d 'result.tmp'),($r|ConvertTo-Json -Compress))
[IO.File]::Move((Join-Path $d 'result.tmp'),(Join-Path $d 'result.json'))
`;

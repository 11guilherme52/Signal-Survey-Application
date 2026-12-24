# Compila o aplicativo e o instalador usando so o que ja vem no Windows. Resultado em .\saida
$ErrorActionPreference = 'Stop'
$r = $PSScriptRoot; $saida = "$r\saida"
$csc = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
New-Item -ItemType Directory -Force $saida | Out-Null

# Icone desenhado aqui (ondas de Wi-Fi), salvo como PNG dentro do .ico
Add-Type -AssemblyName System.Drawing
$imgs = foreach ($t in 16, 32, 48, 256) {
    $b = New-Object Drawing.Bitmap $t, $t; $g = [Drawing.Graphics]::FromImage($b); $g.SmoothingMode = 'AntiAlias'
    $f = New-Object Drawing.SolidBrush ([Drawing.Color]::FromArgb(23, 92, 105)); $d = $t * 0.44
    $p = New-Object Drawing.Drawing2D.GraphicsPath; $u = $t - 1
    $p.AddArc(0, 0, $d, $d, 180, 90); $p.AddArc($u - $d, 0, $d, $d, 270, 90); $p.AddArc($u - $d, $u - $d, $d, $d, 0, 90); $p.AddArc(0, $u - $d, $d, $d, 90, 90); $p.CloseFigure(); $g.FillPath($f, $p)
    $c = New-Object Drawing.Pen ([Drawing.Color]::White), ($t * 0.085); $c.StartCap = 'Round'; $c.EndCap = 'Round'
    foreach ($q in 0.2, 0.4, 0.6) { $g.DrawArc($c, [single]($t * (0.5 - $q / 1.5)), [single]($t * (0.74 - $q / 1.5)), [single]($t * $q * 4 / 3), [single]($t * $q * 4 / 3), 225, 90) }
    $g.FillEllipse([Drawing.Brushes]::White, [single]($t * 0.43), [single]($t * 0.67), [single]($t * 0.14), [single]($t * 0.14))
    $m = New-Object IO.MemoryStream; $b.Save($m, [Drawing.Imaging.ImageFormat]::Png); $g.Dispose(); $b.Dispose(); , @($t, $m.ToArray())
}
$w = New-Object IO.BinaryWriter ([IO.File]::Create("$saida\icone.ico"))
$w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]$imgs.Count); $pos = 6 + 16 * $imgs.Count
foreach ($i in $imgs) { $n = [byte]($i[0] % 256); $w.Write($n); $w.Write($n); $w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]32); $w.Write([uint32]$i[1].Length); $w.Write([uint32]$pos); $pos += $i[1].Length }
foreach ($i in $imgs) { $w.Write([byte[]]$i[1]) }
$w.Close()

$comum = '/nologo', '/target:winexe', '/platform:x64', '/optimize+', '/codepage:65001', "/win32icon:$saida\icone.ico", "/win32manifest:$r\src\app.manifest", '/r:System.Drawing.dll', '/r:System.Windows.Forms.dll', '/r:System.Core.dll', '/r:Microsoft.CSharp.dll'
$web = Get-ChildItem "$r\web" -File | ForEach-Object { "/resource:$($_.FullName),web.$($_.Name)" }
$libs = 'Microsoft.Web.WebView2.Core.dll', 'Microsoft.Web.WebView2.WinForms.dll'
& $csc $comum $web ($libs | ForEach-Object { "/r:$r\libs\$_" }) /r:System.Web.dll /r:System.Web.Extensions.dll /r:System.Management.dll /r:System.ServiceProcess.dll "/out:$saida\MapaWifi.exe" "$r\src\WlanNative.cs" "$r\src\Coletor.cs" "$r\src\Dados.cs" "$r\src\Rotas.cs" "$r\src\Programa.cs"
if ($LASTEXITCODE) { throw 'Falha ao compilar o aplicativo.' }
Copy-Item "$r\libs\*", "$r\src\MapaWifi.exe.config" $saida -Force

$pacote = 'MapaWifi.exe', 'MapaWifi.exe.config', 'Microsoft.Web.WebView2.Core.dll', 'Microsoft.Web.WebView2.WinForms.dll', 'WebView2Loader.dll', 'LICENCAS.txt', 'pdfjs-LICENCA.txt' | ForEach-Object { "/resource:$saida\$_,pacote.$_" }
& $csc $comum $pacote "/out:$saida\Instalar Mapa Wi-Fi.exe" "$r\src\Instalador.cs"
if ($LASTEXITCODE) { throw 'Falha ao compilar o instalador.' }
Get-ChildItem $saida | Select-Object Name, Length

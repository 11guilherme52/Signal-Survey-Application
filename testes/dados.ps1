# Testa so a gravacao dos dados (Dados.cs) em uma pasta temporaria. Nao abre o aplicativo nem usa a placa.
param([string]$Mapa, [string]$Pasta)
$ErrorActionPreference = 'Stop'
Add-Type -Path "$PSScriptRoot\..\src\Dados.cs" -ReferencedAssemblies System, System.Core, System.Web.Extensions
function Conferir($n, $ok) { '{0}  {1}' -f $(if ($ok) { 'OK   ' } else { 'FALHA' }), $n }
function Recusa($f) { try { & $f | Out-Null; $false } catch { $true } }
$txt = [IO.File]::ReadAllText($Mapa)
$d = New-Object MapaWifi.Dados $Pasta
$i = $d.Criar($null, 'Faculdade', 'Terreo', $txt) | ConvertFrom-Json
$a = $i.locais[0].andares[0]; $l = $i.locais[0].id
Conferir "importa 68 pontos, 34 paredes, 3 antenas (veio $($a.pontos), $($a.paredes), $($a.antenas))" ($a.pontos -eq 68 -and $a.paredes -eq 34 -and $a.antenas -eq 3)
Conferir 'arquivo gravado igual ao original' ($d.LerAndar($a.id) -ceq $txt)
$vazio = '{"v":1,"larguraM":25,"proporcao":0.56,"planta":null,"paredes":[],"antenas":[],"pontos":[],"ssids":[],"simular":{}}'
$i = $d.Criar($l, $null, 'Andar 2', $vazio) | ConvertFrom-Json; $b = $i.locais[0].andares[1]
$d.GravarAndar($b.id, $vazio.Replace('"paredes":[]', '"paredes":[{"x1":1,"y1":1,"x2":2,"y2":1}]'))
Conferir 'segundo andar nao altera o primeiro' ($d.LerAndar($a.id) -ceq $txt)
$i = $d.Listar() | ConvertFrom-Json
Conferir 'contagem separada por andar' ($i.locais[0].andares[0].paredes -eq 34 -and $i.locais[0].andares[1].paredes -eq 1)
Conferir 'recusa andar repetido no mesmo local' (Recusa { $d.Criar($l, $null, 'terreo', $vazio) })
Conferir 'recusa conteudo que nao e mapa' ((Recusa { $d.GravarAndar($a.id, 'null') }) -and (Recusa { $d.GravarAndar($a.id, '{"v":1}') }) -and $d.LerAndar($a.id) -ceq $txt)
Conferir 'recusa id fora da lista' (Recusa { $d.LerAndar('..\indice') })
$e = New-Object MapaWifi.Dados $Pasta
Conferir 'reabre com tudo salvo' ((($e.Listar() | ConvertFrom-Json).locais[0].andares.Count -eq 2) -and $e.LerAndar($a.id) -ceq $txt)
$i = $e.Excluir($null, $b.id) | ConvertFrom-Json
Conferir 'excluir manda para a lixeira e abre o que sobrou' ($i.locais[0].andares.Count -eq 1 -and $i.aberto -eq $a.id -and @(Get-ChildItem "$Pasta\lixeira").Count -eq 1)
[IO.File]::WriteAllText("$Pasta\indice.json", 'estragado')
Conferir 'lista danificada: recupera da copia' (((New-Object MapaWifi.Dados $Pasta).Listar() | ConvertFrom-Json).locais.Count -eq 1)
[IO.File]::WriteAllText("$Pasta\indice.json.bak", 'estragado')
Conferir 'lista e copia danificadas: avisa e nao apaga nada' ((Recusa { (New-Object MapaWifi.Dados $Pasta).Listar() }) -and (Test-Path "$Pasta\andares\$($a.id).json"))

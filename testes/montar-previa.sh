# Monta uma previa da tela REAL do aplicativo (os mesmos arquivos web/), ja carregada
# com o mapa do terreo, usando um servidor simulado. So para olhar: nao mede nada.
cd "$(dirname "$0")/.."
MAPA="${1:-../registros/2026-12-16/pontos-e-mapa.json}"
{
  sed '/<link rel="stylesheet"/,$d' web/index.html
  echo '<style>'; cat web/estilo.css; echo '</style>'
  sed -e '1,/<link rel="stylesheet"/d' -e '/<script src=/,$d' web/index.html
  echo '<script>'; cat testes/simulado.js; echo '</script>'
  printf '<script>window.MAPA_PREVIA='; cat "$MAPA"; echo ';</script>'
  cat <<'SEED'
<script>
// Semeia o servidor simulado com um local "Faculdade - Terreo" ja contendo o mapa.
(function () {
  const m = JSON.stringify(window.MAPA_PREVIA), p = window.MAPA_PREVIA, I = SIM.indice();
  const aid = 'terreo', lid = 'faculdade';
  SIM.arq[aid] = m;
  I.locais.push({ id: lid, nome: 'Faculdade', andares: [{ id: aid, nome: 'Térreo', pontos: p.pontos.length, paredes: p.paredes.length, antenas: p.antenas.length }] });
  I.aberto = aid;
})();
</script>
SEED
  for f in diagnostico.js comparacao.js planta.js importar.js demo.js app.js; do echo '<script>'; cat "web/$f"; echo '</script>'; done
  echo '</body></html>'
} > testes/previa.html
wc -c testes/previa.html

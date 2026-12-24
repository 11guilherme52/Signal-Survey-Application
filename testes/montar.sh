# Junta a tela e o servidor simulado em uma pagina so: testes/tela.html
cd "$(dirname "$0")"
{
  sed '/<link rel="stylesheet"/,$d' ../web/index.html; echo '<style>'; cat ../web/estilo.css; echo '</style>'
  sed -e '1,/<link rel="stylesheet"/d' -e '/<script src=/,$d' ../web/index.html
  for f in simulado.js mapa-teste.js ../web/diagnostico.js ../web/comparacao.js ../web/planta.js ../web/importar.js ../web/demo.js ../web/app.js; do echo '<script>'; cat "$f"; echo '</script>'; done
  echo '</body></html>'
} > tela.html

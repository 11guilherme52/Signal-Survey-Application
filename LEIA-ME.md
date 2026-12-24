# Mapa Wi-Fi para desktop: etapas 1 a 4 e 6

## Situação em 23/12/2026

Etapas 2 (Quadro), 3 (Alterações), 4 (Planta) e 6 (Relatório) programadas e testadas no navegador, com rede simulada e plantas inventadas (`testes/quadro.py`, `testes/alteracoes.py`, `testes/planta.py` e `testes/relatorio.py`). O código C# atual compila, e a gravação e as rotas reais foram exercitadas com a tela, fora do Windows. A janela, a placa de Wi-Fi e o instalador seguem sem teste: o roteiro está em `TESTE-LOCAL.md`. Falta conferir dentro do `MapaWifi.exe`, que segue parado no bloqueio do antivírus, importar a planta real da faculdade e repetir um ajuste real da rede.

A tabela abaixo é da etapa 1, sem mudança desde 16/12.

| Parte | Situação |
|---|---|
| Gravação de locais e andares | Testada: 11 de 11 conferências |
| Tela (importar, criar e trocar andar) | Testada no navegador, com servidor simulado |
| `MapaWifi.exe` | Compilou uma vez (depois disso só foi retirado o modo de teste no navegador, sem recompilar); o acesso foi negado e minutos depois o arquivo sumiu. Provável quarentena do Bitdefender corporativo, a confirmar no console |
| Janela, fechamento com gravação, exportar e imprimir | Escritos, não testados |
| Instalador | Escrito, ainda não compilado nem testado |
| Leitura real da placa | Não testada de propósito, para não atrapalhar a análise em andamento |
| Outro computador | Não testado |

Próximo passo: o TI confirmar o bloqueio e autorizar o programa. Não recompilar antes disso.

## Como compilar

`compilar.ps1` usa o compilador que já vem no Windows e gera `saida\MapaWifi.exe` e `saida\Instalar Mapa Wi-Fi.exe`.

## Decisões

- Dados em `%LOCALAPPDATA%\MapaWifi\dados`, fora do OneDrive. Um arquivo por andar; o que é excluído vai para `lixeira`.
- A leitura da placa começa desligada e avisa se o Mapa Wi-Fi antigo (porta 8765) estiver aberto.
- Só desktop: sem site e sem navegador. A janela não abre porta de rede nem acessa a internet. Com a leitura ligada, há um teste de ping até `1.1.1.1`, como no programa antigo.
- `libs\` tem a biblioteca WebView2 1.0.3240.44, assinada pela Microsoft, copiada do suplemento do Teams deste computador. Antes de distribuir, trocar pelo pacote oficial (nuget.org, Microsoft.Web.WebView2).

## Quadro (etapa 2)

- **Mover:** arrasta antenas, pontos, paredes e salas. Cantos de parede encostados andam juntos. Clicar seleciona e abre as propriedades.
- **Antena arrastada:** o aplicativo pergunta se é correção do desenho ou mudança física. A mudança física grava `movidaEm` na antena, e ficam desatualizados os pontos medidos antes que ouviam essa antena ou estão a até 15 m do lugar novo.
- **Paredes:** `material` e `altura` (opcionais; sem altura = até o teto). A perda por material é típica, não medida (tabela `MATERIAIS` em `diagnostico.js`). Parede baixa só conta se cortar a linha entre a antena (2,8 m) e o notebook (1 m).
- **Salas:** `salas: [{ id, nome, pts }]`. O diagnóstico cita a sala de cada ponto.
- **Desfazer/refazer:** até 100 passos por andar aberto. Nunca apaga ponto medido depois da edição.
- O formato do mapa continua `v: 1`: mapas da etapa 1 abrem sem conversão.
- Corrigido: Enter no nome da antena acionava "Remover", e ao criar andar acionava "Cancelar".

## Alterações (etapa 3)

- **Antes:** com a leitura ligada, o aplicativo guarda sozinho os últimos 5 minutos. Vale só com o notebook parado e depois de a alteração anterior assentar.
- **Aviso automático:** mudança de canal (2.4 e 5 GHz) ou de potência (5 GHz, 3 dB ou mais) em antena do mapa é percebida pela varredura. O resto se registra em "Fiz uma alteração".
- **Depois:** espera 1 minuto, junta 120 leituras válidas e 6 varreduras (cerca de 5 minutos) e compara. Desiste em 20 minutos.
- **Fora da conta:** pings durante varredura, notebook suspenso e Wi-Fi desligado (40 s ou mais sem conexão e sem nenhuma antena ouvida).
- **Inconclusivo:** quando as antenas não alteradas também mudaram de sinal (o notebook saiu do lugar) ou quando outra antena mudou durante o teste.
- **Limites** em `comparacao.js`: diferenças pequenas ou dentro do acaso não contam, nem sinal que era e continua bom (-67 dBm ou mais). São valores de partida, a calibrar com ajustes reais.
- **No mapa:** pontos medidos de novo a até 1,5 m, com o mesmo modelo de notebook, entram na comparação de cada alteração.
- O histórico fica no próprio mapa (`alteracoes`), só com os resumos.

## Planta (etapa 4)

- **Formatos:** DXF em texto, PDF (com escolha de página) e imagem. DWG é fechado: no CAD, salvar como DXF ou exportar em PDF.
- **Revisão:** nada entra no mapa sem passar pela tela de conferência. Lá se corrige a escala, tira paredes, escolhe camadas e nomeia salas. Aplicar é um passo só no Desfazer.
- **Paredes:** duas linhas paralelas de 4 a 40 cm entre si viram uma parede no eixo. Se o desenho não tiver paredes com espessura, cada linha longa vira uma. Moldura da folha, escadas e hachuras são descartadas.
- **Escala:** do arquivo (DXF), escrita na planta (PDF, "1:100") ou estimada supondo parede de 15 cm. A estimada erra bastante (nos testes, até 35%) e a tela pede para conferir.
- **Salas:** áreas fechadas pelas paredes, fechando vãos de até 1,4 m. O nome vem do texto dentro delas; sem nome, não entram.
- **Imagem e PDF digitalizado:** só paredes na horizontal e na vertical, sem leitura de nomes.
- **pdf.js:** `web/pdf.js` e `web/pdf.worker.js` são o pdfjs-dist 4.10.38 (build legacy, `.min.mjs`) sem alteração. Roda sem Worker e sem `eval`, para caber na política de segurança da janela. Aumenta o programa em cerca de 1,8 MB.
- Validada só com plantas inventadas. A primeira planta real deve pedir ajustes nos limites de `planta.js`.

## Relatório (etapa 6)

- **PDF:** botão "Relatório". Sai pela janela de impressão, em "Salvar como PDF". Traz conclusão, mapas de calor, pendências, diagnóstico, alterações com antes e depois, antenas e pontos.
- Usa só o que foi medido no mapa: nem a leitura ao vivo nem a simulação de potência entram. Sempre em tema claro.
- **Pendências:** problemas sérios, pontos desatualizados, salas sem ponto atual, última alteração sem conclusão, troca de canal sugerida e antenas sem rádio.
- **PNG:** o mapa da camada escolhida, com o andar inteiro. **CSV:** todos os pontos, no formato do Excel em português.
- "Elaborado por" e observações não são gravados.

## Testes

- `python testes/relatorio.py [pasta]` testa o relatório e salva o PDF, o PNG e o CSV (precisa também do `pdftotext`).
- `python testes/planta.py [pasta de capturas]` testa a importação (precisa também de `pip install ezdxf reportlab pillow shapely`). `python testes/plantas_exemplo.py PASTA` só gera as plantas de exemplo.
- `python testes/alteracoes.py [pasta de capturas]` testa as Alterações com o relógio acelerado (cerca de 5 minutos).
- `python testes/quadro.py [pasta de capturas]` testa o Quadro na tela real (precisa de `pip install playwright` e `playwright install chromium`).
- `testes\dados.ps1 -Mapa <mapa.json> -Pasta <pasta vazia>` testa a gravação.
- `testes\montar.sh` monta `tela.html`. Antes, crie `mapa-teste.js` com `window.MAPA_TESTE = <conteúdo do mapa>;`.
- `MapaWifi.exe --dados PASTA --gravacao leituras.json` toca leituras gravadas, sem usar a placa.

## Continuar em outra máquina

Todo o estado do projeto está nestes arquivos, de propósito: `ESCOPO.md` (o plano e as metas) e este `LEIA-ME.md` (a situação). Para retomar em outro computador:

1. Copie a pasta `projeto-app` inteira (pen drive, OneDrive ou o `.zip` gerado para isso).
2. Abra a pasta no Claude Code do outro computador e peça para ele **ler `ESCOPO.md` e `LEIA-ME.md` antes de mexer**. A memória do Claude não viaja junto com os arquivos; esses dois documentos são o resumo que põe o Claude a par de onde paramos.
3. Requisitos do outro computador: Windows 10 ou 11, 64 bits; .NET Framework 4.8 (já vem no Windows atual); runtime do WebView2 (já vem no Windows 11; no 10, instalar pelo site da Microsoft). Para ver só a prévia da tela, basta abrir `testes/previa.html` no navegador.
4. Mesmo aviso do antivírus: se for Bitdefender corporativo, o `.exe` novo pode cair na quarentena como falso positivo. Crie a exceção de pasta antes de compilar.

Os dados de medição ficam em `%LOCALAPPDATA%\MapaWifi` e **não** vão junto na cópia da pasta — são por computador. Para levar um mapa de uma máquina a outra, use Exportar e Importar dentro do próprio aplicativo.

# Mapa Wi-Fi para desktop: etapa 1

## Situação em 16/12/2026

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

## Testes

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

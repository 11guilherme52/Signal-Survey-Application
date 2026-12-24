# Aplicativo Mapa Wi-Fi para desktop: proposta de escopo

Situação em 23/12/2026: etapas 1 a 4 e 6 programadas; falta a 5 (IA opcional). O antivírus da empresa bloqueou o programa em 16/12, e tudo desde a etapa 2 só foi testado no navegador. Veja LEIA-ME.md.

## Objetivo

Ajudar a ajustar a rede Wi-Fi de qualquer local: medir, comparar antes e depois de cada alteração e indicar o próximo passo, com ou sem IA.

## Requisitos pedidos

1. Instalação prática em qualquer desktop.
2. Análise em tempo real após cada alteração na rede.
3. Funcionar com ou sem IA, integrada por API.
4. Reposicionar antenas no mapa.
5. Quadro de desenho melhor e mais dinâmico.
6. Importar plantas, reconhecendo paredes e locais.

7. Sem usuário, senha ou cadastro: abre direto, importa a planta, salva e exporta o trabalho. Não coleta dados pessoais.
8. Só aplicativo de desktop, rodando localmente. Nenhuma interface web.
9. Referência citada pelo usuário: Signal Survey (análise de rede). O nosso deve ir além, com o que foi aprendido na análise deste piso: dizer o que mudar e comprovar se melhorou.
10. Igualar as funções das ferramentas de site survey (NetSpot, Ekahau, TamoGraph) e superar com a análise em tempo real. Lista e limites na seção "Funções de referência".

## Proposta técnica

- Windows 10 e 11, 64 bits.
- Aproveita a leitura de Wi-Fi, o diagnóstico e a tela que já existem.
- Programa em C# sobre o .NET Framework 4.8, que já vem no Windows atual, com janela própria (WebView2).
- Instalador por usuário, sem exigir administrador.
- Dados no próprio computador. Nada sai dele com a IA desligada.

## Etapas

| Etapa | Entrega | Como saber que está pronta |
|---|---|---|
| 1. Base | Janela própria, instalador, vários locais e andares, importação dos 68 pontos atuais | Instala e abre em outro computador, com os dados atuais |
| 2. Quadro | Arrastar antenas, editar paredes, salas com nome, tipo de parede, desfazer, zoom | Redesenhar este piso sem apagar nada |
| 3. Alterações | Botão "Fiz uma alteração", teste automático antes e depois, histórico | Repetir um ajuste real e obter a comparação sozinho |
| 4. Planta | Importar imagem, PDF ou CAD (DXF), detectar paredes e nomes, com revisão | Testar com a planta real da faculdade |
| 5. IA opcional | Chave de API do usuário, explicações e leitura de plantas | Tudo continua funcionando sem a chave |
| 6. Relatório | PDF com antes, depois e pendências | Gerar o relatório deste piso |

## Funções de referência (site survey)

Em 21/12/2026 o usuário pediu para puxar todas as funções das ferramentas do mercado. Registradas como metas, distribuídas nas etapas acima. O nome "Signal Survey / Sign Server" não foi confirmado; a base são NetSpot, Ekahau e TamoGraph.

Já existe no nosso: importar planta e escala, mapa de calor por camadas, vários andares, posicionar antenas e paredes, medir ping até o roteador e a internet (survey ativo), imprimir relatório.

A acrescentar, por etapa:
- **Etapa 2 (Quadro):** material e altura da parede, usados no diagnóstico; arrastar antenas; desfazer; zoom.
- **Etapa 3 (Alterações):** comparação antes/depois — este é o nosso diferencial sobre o mercado.
- **Etapa 4 (Planta):** importar CAD (formato DXF, mais simples que DWG) além de imagem e PDF.
- **Etapa 6 (Relatório):** PDF com mapa de calor, antes/depois e pendências; exportar PNG do mapa e CSV dos pontos (já exportamos JSON).
- **Camadas de mapa de calor:** ampliar as atuais com sinal/ruído e cobertura por antena.
- **Sugestão de posição de antena:** versão simples, por heurística (apontar onde falta cobertura). Não prometer a "colocação automática" dos produtos premium.

Limites técnicos a deixar claros (não são promessa):
- **Análise de espectro (interferência que não é Wi-Fi, como micro-ondas):** a placa comum do notebook NÃO faz isso. Precisa de hardware dedicado (analisador de espectro / SDR, tipo Wi-Spy ou Ekahau Sidekick). Fica como item opcional, dependente de equipamento.
- **Integração com Cisco/Meraki e hardware próprio:** fora do nosso caso. O equipamento da faculdade é Cambium; ler dados da controladora Cambium por API é a possibilidade a verificar (ver Cuidados).
- **App companheiro no celular:** item grande, para avaliar depois; não entra nas 6 etapas atuais.

## Cuidados

- Mover uma antena no mapa pode ser correção de posição ou mudança física. O aplicativo precisa perguntar: só a mudança física torna as medições antigas desatualizadas.
- A chave da IA fica protegida no Windows, nunca no arquivo do projeto.
- Com a IA ligada, mostrar o que será enviado antes do primeiro envio.
- O aplicativo não altera as antenas. Ler dados da Cambium por API é uma possibilidade a verificar.
- Sem assinatura digital, o Windows pode mostrar um aviso ao instalar.

## Aprendizados da análise que viram regra

- Só concluir com medições que ainda valem.
- Descontar a perda causada pela própria varredura.
- Separar suspensão e Wi-Fi desligado de queda real.
- Avisar quando o notebook fica no 2.4 GHz congestionado com um bom 5 GHz disponível.
- Uma alteração por vez, sempre com teste depois.

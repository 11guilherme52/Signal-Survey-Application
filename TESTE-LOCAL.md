# Roteiro do teste no notebook

Tudo desde a etapa 2 só rodou no navegador, com rede simulada. Este roteiro confere o programa de verdade. Leva cerca de 40 minutos.

## Antes

- **Notebook da empresa:** só depois de o TI autorizar. O antivírus corporativo bloqueou o programa em 16/12; não contorne o bloqueio.
- **Notebook pessoal:** Windows 10 ou 11, 64 bits. Feche o Mapa Wi-Fi antigo (porta 8765), se estiver aberto.

## 1. Compilar

1. No GitHub, abra o branch `etapa-6-relatorio`, clique em **Code > Download ZIP** e extraia em uma pasta simples, como `C:\MapaWifi`, fora do OneDrive.
2. Abra o PowerShell nessa pasta e rode:

   ```
   powershell -ExecutionPolicy Bypass -File .\compilar.ps1
   ```

3. Deve aparecer a lista com `MapaWifi.exe` e `Instalar Mapa Wi-Fi.exe`, na pasta `saida`. Se um deles sumir em seguida, foi o antivírus: anote o aviso e pare.

## 2. Testar sem instalar

```
.\saida\MapaWifi.exe --dados C:\MapaWifi\dados-teste
```

| # | Faça | Deve acontecer |
|---|---|---|
| 1 | Abrir o programa | Janela própria, com o convite para criar um local |
| 2 | Criar um local e um andar | O mapa vazio aparece |
| 3 | Carregar planta: um PDF e, se tiver, um DXF | Abre a conferência, com paredes e salas |
| 4 | Aplicar, arrastar uma parede e usar Desfazer | Tudo volta |
| 5 | Iniciar leitura | Sinal, roteador e internet aparecem em segundos; as antenas, em até 25 s |
| 6 | Marcar uma antena, embaixo dela | Os rádios mais fortes já vêm marcados |
| 7 | Medir 3 pontos, parado uns 15 s em cada | Os pontos ficam no mapa, com cores |
| 8 | Ficar parado 5 minutos | O aviso muda para "pode alterar quando quiser" |
| 9 | Mudar o canal do seu roteador | O aplicativo percebe sozinho, se a antena estiver no mapa |
| 10 | "Fui eu: comparar" e esperar uns 5 minutos | Sai o resultado, com a tabela de antes e depois |
| 11 | Desligar e religar o Wi-Fi do notebook | Não trava. Um desligamento de mais de 40 s durante o teste não conta como queda |
| 12 | Relatório > Gerar PDF > "Salvar como PDF" | O PDF abre e tem todas as partes |
| 13 | Relatório > PNG e CSV; Exportar | Os três arquivos são salvos; o CSV abre certo no Excel |
| 14 | Fechar logo depois de mudar algo e abrir de novo | A mudança está lá |

## 3. Testar o instalador

Rode `saida\Instalar Mapa Wi-Fi.exe`. Ele não pede administrador. Confira o atalho, abra, feche e desinstale pelo Windows.

## O que anotar

Número do passo, o que apareceu e uma captura da tela. Para os passos 5 a 10, anote também o modelo da placa Wi-Fi, que aparece no topo da janela.

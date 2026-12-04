# RestauranteDB · Sistema de demonstração (MongoDB)

Sistema web que opera na prática o banco `restaurante` do Projeto Final NoSQL:
abertura de comandas, lançamento de itens com baixa automática de estoque, fechamento
com pagamento, cadastros, explorador de coleções, execução das 30 consultas do
relatório, testes das regras de validação e um console do mongosh.

## Pré-requisitos

- MongoDB Community Server em execução (porta padrão 27017)
- mongosh no PATH (usado pelas telas "30 consultas", "Console" e pelo botão de restaurar)
- Node.js 18 ou superior

## Como executar (PowerShell)

```powershell
# 1. carregar o banco (só na primeira vez)
cd CJOBDD2\nosql\scripts
mongosh --file 01_estrutura.js
mongosh --file 02_carga.js

# 2. iniciar o sistema
cd ..\..\app
npm install
npm start
```

Depois abra **http://localhost:3000** no navegador. Para encerrar, pressione `Ctrl+C`
no terminal.

## Roteiro sugerido para a apresentação

1. **Painel**: indicadores calculados por agregações no momento da abertura.
2. **Comandas → + Nova comanda**: abrir uma comanda de salão e lançar itens; o aviso
   mostra os insumos baixados do estoque (veja depois em **Estoque → Últimas movimentações**).
3. Lançar **o mesmo produto duas vezes**: o MongoDB recusa pela regra RN17.
4. **Fechar e receber**: dividir o pagamento em duas formas e registrar a avaliação.
5. **Clientes**: cadastrar com telefone inválido ou repetido para ver a recusa.
6. **Validação → Executar todos**: oito gravações inválidas recusadas pelo servidor.
7. **30 consultas**: executar qualquer consulta do relatório ao vivo.
8. **Console**: responder perguntas do professor com comandos do mongosh.
9. **Painel → Restaurar dados originais** ao terminar, para as consultas voltarem
   aos resultados do relatório.

## Configuração opcional

| Variável      | Padrão                       |
|---------------|------------------------------|
| `MONGO_URL`   | `mongodb://127.0.0.1:27017`  |
| `DB_NAME`     | `restaurante`                |
| `PORT`        | `3000`                       |
| `MONGOSH`     | `mongosh` (`mongosh.exe` no Windows) |
| `SCRIPTS_DIR` | `../nosql/scripts`           |

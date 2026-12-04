// RestauranteDB NoSQL - criação das coleções, validação de esquema e índices
db = db.getSiblingDB("restaurante");
db.dropDatabase();

const dec = { bsonType: "decimal" };
const data = { bsonType: "date" };

db.createCollection("formas_pagamento", { validator: { $jsonSchema: {
  bsonType: "object", required: ["_id", "descricao", "taxa_operadora"],
  properties: { descricao: { bsonType: "string" }, taxa_operadora: dec } } } });

db.createCollection("funcionarios", { validator: { $jsonSchema: {
  bsonType: "object", required: ["_id", "nome", "cpf", "cargo", "ativo"],
  properties: {
    cpf: { bsonType: "string", pattern: "^[0-9]{11}$" },
    salario: dec, ativo: { bsonType: "bool" },
    cargo: { bsonType: "object", required: ["_id", "nome"] } } } } });

db.createCollection("mesas", { validator: { $jsonSchema: {
  bsonType: "object", required: ["_id", "numero", "capacidade", "area"],
  properties: { capacidade: { bsonType: "int", minimum: 1 },
    area: { bsonType: "object", required: ["_id", "nome"] } } } } });

db.createCollection("clientes", { validator: { $jsonSchema: {
  bsonType: "object", required: ["_id", "nome", "telefone", "cidade"],
  properties: {
    telefone: { bsonType: "string", pattern: "^[0-9]{10,11}$" },
    email: { bsonType: ["string", "null"] },
    enderecos: { bsonType: "array", items: { bsonType: "object",
      required: ["_id", "logradouro", "bairro", "cidade"] } } } } } });

db.createCollection("produtos", { validator: { $jsonSchema: {
  bsonType: "object",
  required: ["_id", "nome", "preco_venda", "categoria", "ativo"],
  properties: {
    preco_venda: { bsonType: "decimal", minimum: 0.01 },
    ativo: { bsonType: "bool" },
    categoria: { bsonType: "object", required: ["_id", "nome"] },
    historico_precos: { bsonType: "array" },
    ficha_tecnica: { bsonType: "array", items: { bsonType: "object",
      required: ["id_insumo", "quantidade"] } } } } } });

db.createCollection("reservas", { validator: { $jsonSchema: {
  bsonType: "object",
  required: ["_id", "id_cliente", "id_mesa", "data_hora", "status"],
  properties: { data_hora: data, qtd_pessoas: { bsonType: "int", minimum: 1 },
    status: { enum: ["Confirmada", "Realizada", "Cancelada",
                     "Não compareceu"] } } } } });

db.createCollection("comandas", { validator: { $and: [ { $jsonSchema: {
  bsonType: "object",
  required: ["_id", "tipo", "status", "taxa_servico", "data_abertura",
             "atendente", "itens"],
  properties: {
    tipo: { enum: ["Salão", "Delivery", "Retirada"] },
    status: { enum: ["Aberta", "Fechada", "Cancelada"] },
    taxa_servico: { bsonType: "decimal", minimum: 0, maximum: 20 },
    data_abertura: data,
    itens: { bsonType: "array", minItems: 1, items: { bsonType: "object",
      required: ["id_produto", "quantidade", "preco_unitario"],
      properties: { quantidade: { bsonType: "int", minimum: 1 },
                    preco_unitario: dec } } },
    pagamentos: { bsonType: "array", items: { bsonType: "object",
      required: ["forma", "valor"], properties: { valor: dec } } },
    avaliacao: { bsonType: "object", properties: {
      nota_comida: { bsonType: "int", minimum: 1, maximum: 5 },
      nota_atendimento: { bsonType: "int", minimum: 1, maximum: 5 } } } } } },
  { $expr: { $and: [
    // RN13: comanda de salão tem mesa; entrega e retirada não têm
    { $eq: [{ $eq: ["$tipo", "Salão"] },
            { $ne: [{ $ifNull: ["$mesa", null] }, null] }] },
    // RN15: fechamento não pode ser anterior à abertura
    { $or: [{ $eq: [{ $ifNull: ["$data_fechamento", null] }, null] },
            { $gte: ["$data_fechamento", "$data_abertura"] }] },
    // RN17: o mesmo produto aparece uma única vez na comanda
    { $eq: [{ $size: { $setUnion: ["$itens.id_produto", []] } },
            { $size: "$itens" }] },
    // RN20: comanda cancelada não recebe pagamento
    { $or: [{ $ne: ["$status", "Cancelada"] },
            { $eq: [{ $size: { $ifNull: ["$pagamentos", []] } }, 0] }] }
  ] } } ] } });

db.createCollection("fornecedores", { validator: { $jsonSchema: {
  bsonType: "object", required: ["_id", "razao_social", "cnpj", "cidade"],
  properties: { cnpj: { bsonType: "string", pattern: "^[0-9]{14}$" } } } } });

db.createCollection("insumos", { validator: { $jsonSchema: {
  bsonType: "object",
  required: ["_id", "nome", "estoque_atual", "estoque_minimo", "unidade",
             "id_fornecedor"],
  properties: { estoque_atual: { bsonType: "decimal", minimum: 0 },
    estoque_minimo: dec, custo_unitario: dec } } } });

db.createCollection("compras", { validator: { $jsonSchema: {
  bsonType: "object",
  required: ["_id", "id_fornecedor", "numero_nf", "data_compra", "itens"],
  properties: { itens: { bsonType: "array", minItems: 1 } } } } });

db.createCollection("movimentacoes_estoque", { validator: { $and: [ { $jsonSchema: {
  bsonType: "object",
  required: ["_id", "id_insumo", "tipo", "quantidade", "data_movimentacao"],
  properties: { tipo: { enum: ["Entrada", "Saída", "Ajuste"] },
                quantidade: dec } } },
  // RN26: entradas positivas, saídas negativas, ajustes diferentes de zero
  { $expr: { $or: [
    { $and: [{ $eq: ["$tipo", "Entrada"] }, { $gt: ["$quantidade", 0] }] },
    { $and: [{ $eq: ["$tipo", "Saída"] }, { $lt: ["$quantidade", 0] }] },
    { $and: [{ $eq: ["$tipo", "Ajuste"] }, { $ne: ["$quantidade", 0] }] }
  ] } } ] } });

// Índices: equivalentes às restrições UNIQUE e índices do modelo relacional
db.funcionarios.createIndex({ cpf: 1 }, { unique: true });
db.mesas.createIndex({ numero: 1 }, { unique: true });
db.clientes.createIndex({ telefone: 1 }, { unique: true });
db.produtos.createIndex({ nome: 1 }, { unique: true });
db.produtos.createIndex({ "categoria._id": 1 });
db.reservas.createIndex({ id_mesa: 1, data_hora: 1 }, { unique: true });
db.comandas.createIndex({ data_abertura: 1 });
db.comandas.createIndex({ id_cliente: 1 });
db.comandas.createIndex({ "itens.id_produto": 1 });
db.comandas.createIndex({ id_reserva: 1 }, { unique: true,
  partialFilterExpression: { id_reserva: { $type: "int" } } });
db.fornecedores.createIndex({ cnpj: 1 }, { unique: true });
db.insumos.createIndex({ nome: 1 }, { unique: true });
db.compras.createIndex({ id_fornecedor: 1, numero_nf: 1 }, { unique: true });
db.movimentacoes_estoque.createIndex({ id_insumo: 1, data_movimentacao: 1 });

print("Coleções criadas: " + db.getCollectionNames().length);

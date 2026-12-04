// RestauranteDB NoSQL - sistema de demonstração (Node.js + Express + MongoDB)
// Uso: npm install && npm start  ->  http://localhost:3000
const express = require("express");
const path = require("path");
const fs = require("fs");
const os = require("os");
const { spawn } = require("child_process");
const { MongoClient, Decimal128 } = require("mongodb");

const MONGO_URL = process.env.MONGO_URL || "mongodb://127.0.0.1:27017";
const DB_NAME = process.env.DB_NAME || "restaurante";
const PORT = Number(process.env.PORT || 3000);
const MONGOSH = process.env.MONGOSH || (process.platform === "win32" ? "mongosh.exe" : "mongosh");
const CONSULTAS = JSON.parse(fs.readFileSync(path.join(__dirname, "consultas.json"), "utf8"));

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));
let client, db;

// ----------------------------------------------------------------- utilidades
const dec = (n, casas = 2) => Decimal128.fromString(Number(n).toFixed(casas));
const num = (v) => (v == null ? null : Number(v.toString()));
const arred = (x) => Math.round((x + Number.EPSILON) * 100) / 100;
function plain(v) {                       // converte tipos BSON para JSON simples
  if (v == null) return v;
  if (v instanceof Decimal128 || v._bsontype === "Decimal128") return Number(v.toString());
  if (v instanceof Date) return v.toISOString();
  if (Array.isArray(v)) return v.map(plain);
  if (typeof v === "object") { const o = {}; for (const k of Object.keys(v)) o[k] = plain(v[k]); return o; }
  return v;
}
async function nextId(coll, campo = "_id") {
  if (campo === "_id") {
    const d = await db.collection(coll).find({}, { projection: { _id: 1 } }).sort({ _id: -1 }).limit(1).next();
    return (d ? d._id : 0) + 1;
  }
  const r = await db.collection(coll).aggregate([{ $unwind: "$" + campo.split(".")[0] },
    { $group: { _id: null, m: { $max: "$" + campo } } }]).next();
  return ((r && r.m) || 0) + 1;
}
function subtotalComanda(c) { return c.itens.reduce((s, i) => s + i.quantidade * num(i.preco_unitario), 0); }
function totalComanda(c) {
  const consumo = arred(subtotalComanda(c) * (1 + num(c.taxa_servico) / 100));
  return arred(consumo + (c.entrega ? num(c.entrega.taxa_entrega) : 0));
}
// erros do MongoDB em mensagens legíveis (validação de esquema e chave duplicada)
function erroMongo(res, e) {
  if (e.code === 121) {
    const regra = e.errInfo && e.errInfo.regra ? " " + e.errInfo.regra + "."
      : JSON.stringify(e.errInfo || {}).includes("$expr") ? " Uma regra de negócio da coleção ($expr) não foi satisfeita." : "";
    return res.status(400).json({ erro: "Documento rejeitado pela validação de esquema do MongoDB (código 121)." + regra,
      tipo: "validacao", detalhes: e.errInfo ? plain(e.errInfo.details) : null });
  }
  if (e.code === 11000) {
    return res.status(400).json({ erro: "Valor duplicado em um índice único (código 11000): " +
      JSON.stringify(e.keyValue || {}), tipo: "duplicado" });
  }
  if (e.status) return res.status(e.status).json({ erro: e.message });
  console.error(e);
  return res.status(500).json({ erro: e.message });
}
const falha = (status, message) => Object.assign(new Error(message), { status });
const rota = (fn) => (req, res) => fn(req, res).catch((e) => erroMongo(res, e));

// ----------------------------------------------------------------- painel
app.get("/api/resumo", rota(async (req, res) => {
  const nomes = (await db.listCollections().toArray()).map((c) => c.name).sort();
  const colecoes = [];
  for (const n of nomes) colecoes.push({ nome: n, documentos: await db.collection(n).estimatedDocumentCount() });
  const [fat] = await db.collection("comandas").aggregate([
    { $match: { status: "Fechada" } }, { $unwind: "$pagamentos" },
    { $group: { _id: null, total: { $sum: "$pagamentos.valor" }, n: { $addToSet: "$_id" } } },
    { $project: { total: 1, comandas: { $size: "$n" } } }]).toArray();
  const abertas = await db.collection("comandas").countDocuments({ status: "Aberta" });
  const estoqueBaixo = await db.collection("insumos").countDocuments({ $expr: { $lt: ["$estoque_atual", "$estoque_minimo"] } });
  const [aval] = await db.collection("comandas").aggregate([{ $match: { avaliacao: { $exists: true } } },
    { $group: { _id: null, comida: { $avg: "$avaliacao.nota_comida" }, atend: { $avg: "$avaliacao.nota_atendimento" }, n: { $sum: 1 } } }]).toArray();
  const porDia = await db.collection("comandas").aggregate([
    { $match: { status: "Fechada" } }, { $unwind: "$pagamentos" },
    { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$data_abertura", timezone: "-03:00" } },
                total: { $sum: "$pagamentos.valor" } } }, { $sort: { _id: -1 } }, { $limit: 14 }, { $sort: { _id: 1 } }]).toArray();
  const topProdutos = await db.collection("comandas").aggregate([
    { $match: { status: "Fechada" } }, { $unwind: "$itens" },
    { $group: { _id: "$itens.produto", qtd: { $sum: "$itens.quantidade" } } }, { $sort: { qtd: -1 } }, { $limit: 5 }]).toArray();
  const hello = await db.admin().command({ hello: 1 });
  res.json(plain({ colecoes, faturamento: fat ? fat.total : 0, comandasFechadas: fat ? fat.comandas : 0, abertas,
    estoqueBaixo, avaliacao: aval || null, porDia, topProdutos, banco: DB_NAME,
    versao: (await db.admin().command({ buildInfo: 1 })).version, replicaSet: hello.setName || null }));
}));

// ----------------------------------------------------------------- explorador de coleções
const CAMPOS_TEXTO = ["nome", "razao_social", "descricao", "produto", "numero_nf", "origem", "status", "tipo", "telefone", "cnpj", "cpf"];
app.get("/api/colecoes/:nome", rota(async (req, res) => {
  const nomes = (await db.listCollections().toArray()).map((c) => c.name);
  if (!nomes.includes(req.params.nome)) throw falha(404, "Coleção inexistente");
  const coll = db.collection(req.params.nome);
  const q = (req.query.q || "").trim();
  let filtro = {};
  if (q) {
    const rx = { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" };
    filtro = { $or: CAMPOS_TEXTO.map((c) => ({ [c]: rx })) };
    if (/^\d+$/.test(q)) filtro.$or.push({ _id: Number(q) });
  }
  const limit = Math.min(Number(req.query.limit || 25), 100), skip = Number(req.query.skip || 0);
  const [docs, total] = await Promise.all([coll.find(filtro).sort({ _id: -1 }).skip(skip).limit(limit).toArray(),
                                           coll.countDocuments(filtro)]);
  const opts = await db.listCollections({ name: req.params.nome }).next();
  const indices = await coll.indexes();
  res.json(plain({ docs, total, validador: opts.options.validator || null, indices }));
}));

// ----------------------------------------------------------------- listas auxiliares para os formulários
app.get("/api/aux", rota(async (req, res) => {
  const [mesas, funcionarios, produtos, formas, clientes, insumos] = await Promise.all([
    db.collection("mesas").find().sort({ numero: 1 }).toArray(),
    db.collection("funcionarios").find({ ativo: true }).sort({ nome: 1 }).toArray(),
    db.collection("produtos").find({ ativo: true }).sort({ "categoria._id": 1, nome: 1 }).toArray(),
    db.collection("formas_pagamento").find().sort({ _id: 1 }).toArray(),
    db.collection("clientes").find().sort({ nome: 1 }).toArray(),
    db.collection("insumos").find().sort({ nome: 1 }).toArray()]);
  const categorias = await db.collection("produtos").aggregate([{ $group: { _id: "$categoria._id", categoria: { $first: "$categoria" } } },
    { $sort: { _id: 1 } }, { $replaceWith: "$categoria" }]).toArray();
  const cidades = await db.collection("clientes").aggregate([{ $group: { _id: "$cidade._id", cidade: { $first: "$cidade" } } },
    { $sort: { _id: 1 } }, { $replaceWith: "$cidade" }]).toArray();
  const ocupadas = (await db.collection("comandas").find({ status: "Aberta", mesa: { $ne: null } }, { projection: { "mesa._id": 1 } })
    .toArray()).map((c) => c.mesa._id);
  res.json(plain({ mesas, funcionarios, produtos, formas, clientes, insumos, categorias, cidades, ocupadas }));
}));

// ----------------------------------------------------------------- cadastros
app.post("/api/clientes", rota(async (req, res) => {
  const b = req.body;
  const cidade = await db.collection("clientes").aggregate([{ $match: { "cidade._id": Number(b.cidade_id) } },
    { $limit: 1 }, { $replaceWith: "$cidade" }]).next();
  const doc = { _id: await nextId("clientes"), nome: (b.nome || "").trim(), telefone: (b.telefone || "").replace(/[\s().-]/g, ""),
    email: b.email ? b.email.trim() : null, data_cadastro: new Date(), cidade, enderecos: [] };
  if (b.logradouro) {
    doc.enderecos.push({ _id: await nextId("clientes", "enderecos._id"), logradouro: b.logradouro, numero: b.numero || null,
      bairro: b.bairro || "", cep: (b.cep || "").replace(/\D/g, "") || null, complemento: b.complemento || null, cidade });
  }
  if (!cidade) delete doc.cidade;            // deixa a validação do MongoDB acusar a ausência da cidade
  await db.collection("clientes").insertOne(doc);
  res.status(201).json(plain(doc));
}));

app.post("/api/produtos", rota(async (req, res) => {
  const b = req.body;
  const categoria = await db.collection("produtos").aggregate([{ $match: { "categoria._id": Number(b.categoria_id) } },
    { $limit: 1 }, { $replaceWith: "$categoria" }]).next();
  const ficha = [];
  for (const f of b.ficha || []) {
    if (!f.id_insumo || !f.quantidade) continue;
    const ins = await db.collection("insumos").findOne({ _id: Number(f.id_insumo) });
    if (!ins) throw falha(400, "Insumo " + f.id_insumo + " não existe");
    ficha.push({ id_insumo: ins._id, insumo: ins.nome, quantidade: dec(f.quantidade, 3), unidade: ins.unidade.sigla });
  }
  const doc = { _id: await nextId("produtos"), nome: (b.nome || "").trim(),
    preco_venda: b.preco === "" || b.preco == null ? null : dec(b.preco), tempo_preparo_min: b.tempo ? Number(b.tempo) : null,
    ativo: true, categoria, historico_precos: [], ficha_tecnica: ficha };
  if (doc.preco_venda === null) delete doc.preco_venda;
  await db.collection("produtos").insertOne(doc);
  res.status(201).json(plain(doc));
}));

app.patch("/api/produtos/:id/preco", rota(async (req, res) => {
  const id = Number(req.params.id), novo = dec(req.body.preco);
  const p = await db.collection("produtos").findOne({ _id: id });
  if (!p) throw falha(404, "Produto não encontrado");
  const hist = { _id: await nextId("produtos", "historico_precos._id"), preco_anterior: p.preco_venda, preco_novo: novo,
    data_alteracao: new Date() };
  await db.collection("produtos").updateOne({ _id: id }, { $set: { preco_venda: novo }, $push: { historico_precos: hist } });
  res.json(plain(await db.collection("produtos").findOne({ _id: id })));
}));

// ----------------------------------------------------------------- comandas
async function montarItem(b) {
  const p = await db.collection("produtos").findOne({ _id: Number(b.id_produto), ativo: true });
  if (!p) throw falha(400, "Produto inválido ou inativo");
  return { produto: p, item: { _id: await nextId("comandas", "itens._id"), id_produto: p._id, produto: p.nome,
    categoria: p.categoria.nome, quantidade: Number(b.quantidade), preco_unitario: p.preco_venda,
    observacao: b.observacao || null } };
}
// Confere o estoque de todos os insumos da ficha técnica antes de gravar
async function conferirEstoque(produto, qtd) {
  const baixas = (produto.ficha_tecnica || []).map((f) => ({
    id: f.id_insumo, nome: f.insumo, q: num(f.quantidade) * qtd }));
  for (const b of baixas) {
    const ins = await db.collection("insumos").findOne({ _id: b.id });
    if (num(ins.estoque_atual) < b.q) {
      const atual = num(ins.estoque_atual).toFixed(3);
      throw falha(400, `Estoque insuficiente de ${b.nome}: há ${atual}, ` +
                       `seriam necessários ${b.q.toFixed(3)}`);
    }
  }
  return baixas;
}

// RN27: baixa os insumos da ficha técnica do produto e registra
// cada saída na coleção movimentacoes_estoque
async function baixarEstoque(baixas, idComanda) {
  let idMov = await nextId("movimentacoes_estoque");
  for (const b of baixas) {
    await db.collection("insumos").updateOne(
      { _id: b.id }, { $inc: { estoque_atual: dec(-b.q, 3) } });
    await db.collection("movimentacoes_estoque").insertOne({
      _id: idMov++, id_insumo: b.id, tipo: "Saída",
      quantidade: dec(-b.q, 3), data_movimentacao: new Date(),
      origem: "Comanda " + idComanda });
  }
  return baixas;
}

app.get("/api/comandas", rota(async (req, res) => {
  const filtro = req.query.status ? { status: req.query.status } : {};
  const lista = await db.collection("comandas").find(filtro).sort({ _id: -1 }).limit(Number(req.query.limit || 30)).toArray();
  res.json(plain(lista.map((c) => ({ ...c, subtotal: subtotalComanda(c), total: totalComanda(c) }))));
}));
app.get("/api/comandas/:id", rota(async (req, res) => {
  const c = await db.collection("comandas").findOne({ _id: Number(req.params.id) });
  if (!c) throw falha(404, "Comanda não encontrada");
  const cliente = c.id_cliente ? await db.collection("clientes").findOne({ _id: c.id_cliente }, { projection: { nome: 1, telefone: 1 } }) : null;
  res.json(plain({ ...c, cliente, subtotal: subtotalComanda(c), total: totalComanda(c) }));
}));

app.post("/api/comandas", rota(async (req, res) => {
  const b = req.body;
  const atendente = await db.collection("funcionarios").findOne({ _id: Number(b.atendente_id) });
  if (!atendente) throw falha(400, "Escolha o atendente");
  let mesa = null;
  if (b.mesa_id) {
    const m = await db.collection("mesas").findOne({ _id: Number(b.mesa_id) });
    if (await db.collection("comandas").findOne({ status: "Aberta", "mesa._id": m._id })) throw falha(400, `A mesa ${m.numero} já tem comanda aberta`);
    mesa = { _id: m._id, numero: m.numero, area: m.area.nome };
  }
  const { produto, item } = await montarItem(b);
  const baixas = await conferirEstoque(produto, item.quantidade);
  const id = await nextId("comandas");
  const doc = { _id: id, tipo: b.tipo, status: "Aberta", qtd_pessoas: b.qtd_pessoas ? Number(b.qtd_pessoas) : null,
    taxa_servico: dec(b.tipo === "Salão" ? 10 : 0), data_abertura: new Date(), data_fechamento: null, mesa,
    atendente: { _id: atendente._id, nome: atendente.nome }, id_cliente: b.id_cliente ? Number(b.id_cliente) : null,
    id_reserva: null, itens: [item], pagamentos: [] };
  await db.collection("comandas").insertOne(doc);      // o validador confere RN13 (mesa x tipo), quantidade etc.
  await baixarEstoque(baixas, id);
  res.status(201).json(plain({ comanda: doc, baixas }));
}));

app.post("/api/comandas/:id/itens", rota(async (req, res) => {
  const id = Number(req.params.id);
  const c = await db.collection("comandas").findOne({ _id: id });
  if (!c || c.status !== "Aberta") {
    throw falha(400, "Só é possível lançar itens em comanda aberta");
  }
  const { produto, item } = await montarItem(req.body);
  const baixas = await conferirEstoque(produto, item.quantidade);
  try {
    // o validador da coleção confere a RN17 e os tipos dos campos
    await db.collection("comandas").updateOne(
      { _id: id, status: "Aberta" }, { $push: { itens: item } });
  } catch (e) {
    const repetido = c.itens.some((i) => i.id_produto === item.id_produto);
    if (e.code === 121 && repetido) {
      const regra = "RN17: o mesmo produto não pode aparecer duas vezes " +
                    "na comanda (altere a quantidade)";
      e.errInfo = { regra, ...e.errInfo };
    }
    throw e;
  }
  await baixarEstoque(baixas, id);
  res.json(plain({ item, baixas }));
}));

app.post("/api/comandas/:id/fechar", rota(async (req, res) => {
  const id = Number(req.params.id);
  const c = await db.collection("comandas").findOne({ _id: id });
  if (!c || c.status !== "Aberta") throw falha(400, "Comanda não está aberta");
  const total = totalComanda(c);
  const pags = (req.body.pagamentos || []).filter((p) => p.forma_id && Number(p.valor) > 0);
  const soma = arred(pags.reduce((s, p) => s + Number(p.valor), 0));
  if (Math.abs(soma - total) > 0.001) throw falha(400, `A soma dos pagamentos (R$ ${soma.toFixed(2)}) deve ser igual ao total (R$ ${total.toFixed(2)})`);
  let idPag = await nextId("comandas", "pagamentos._id");
  const agora = new Date(), pagamentos = [];
  for (const p of pags) {
    const f = await db.collection("formas_pagamento").findOne({ _id: Number(p.forma_id) });
    pagamentos.push({ _id: idPag++, forma: f, valor: dec(p.valor), data_pagamento: agora });
  }
  const set = { status: "Fechada", data_fechamento: agora, pagamentos };
  const a = req.body.avaliacao;
  if (a && a.nota_comida) set.avaliacao = { _id: await nextId("comandas", "avaliacao._id"), nota_comida: Number(a.nota_comida),
    nota_atendimento: Number(a.nota_atendimento), comentario: a.comentario || null, data_avaliacao: agora };
  await db.collection("comandas").updateOne({ _id: id, status: "Aberta" }, { $set: set });
  res.json(plain({ total, pagamentos }));
}));

app.post("/api/comandas/:id/cancelar", rota(async (req, res) => {
  const id = Number(req.params.id);
  const r = await db.collection("comandas").updateOne({ _id: id, status: "Aberta" },
    { $set: { status: "Cancelada", data_fechamento: new Date() } });
  if (!r.matchedCount) throw falha(400, "Comanda não está aberta");
  res.json({ ok: true });
}));

// ----------------------------------------------------------------- estoque
app.get("/api/estoque", rota(async (req, res) => {
  const insumos = await db.collection("insumos").aggregate([
    { $lookup: { from: "fornecedores", localField: "id_fornecedor", foreignField: "_id", as: "f" } },
    { $set: { fornecedor: { $first: "$f.razao_social" }, baixo: { $lt: ["$estoque_atual", "$estoque_minimo"] } } },
    { $project: { f: 0 } }, { $sort: { baixo: -1, nome: 1 } }]).toArray();
  const movs = await db.collection("movimentacoes_estoque").aggregate([{ $sort: { _id: -1 } }, { $limit: 15 },
    { $lookup: { from: "insumos", localField: "id_insumo", foreignField: "_id", as: "i" } },
    { $set: { insumo: { $first: "$i.nome" }, unidade: { $first: "$i.unidade.sigla" } } }, { $project: { i: 0 } }]).toArray();
  res.json(plain({ insumos, movs }));
}));

// ----------------------------------------------------------------- testes de validação (todos devem ser rejeitados)
const TESTES = {
  salao_sem_mesa: { titulo: "Comanda de salão sem mesa (RN13)", fn: async () => db.collection("comandas").insertOne({
    _id: 990001, tipo: "Salão", status: "Aberta", taxa_servico: dec(10), data_abertura: new Date(), mesa: null,
    atendente: { _id: 1, nome: "Teste" }, itens: [{ id_produto: 1, quantidade: 1, preco_unitario: dec(42) }] }) },
  taxa_25: { titulo: "Taxa de serviço de 25% (máximo 20%)", fn: async () => db.collection("comandas").insertOne({
    _id: 990002, tipo: "Retirada", status: "Aberta", taxa_servico: dec(25), data_abertura: new Date(), mesa: null,
    atendente: { _id: 1, nome: "Teste" }, itens: [{ id_produto: 1, quantidade: 1, preco_unitario: dec(42) }] }) },
  produto_repetido: { titulo: "Mesmo produto duas vezes na comanda (RN17)", fn: async () => db.collection("comandas").insertOne({
    _id: 990003, tipo: "Retirada", status: "Aberta", taxa_servico: dec(0), data_abertura: new Date(), mesa: null,
    atendente: { _id: 1, nome: "Teste" }, itens: [{ id_produto: 1, quantidade: 1, preco_unitario: dec(42) },
                                                 { id_produto: 1, quantidade: 2, preco_unitario: dec(42) }] }) },
  cancelada_paga: { titulo: "Comanda cancelada com pagamento (RN20)", fn: async () => db.collection("comandas").insertOne({
    _id: 990004, tipo: "Retirada", status: "Cancelada", taxa_servico: dec(0), data_abertura: new Date(), mesa: null,
    atendente: { _id: 1, nome: "Teste" }, itens: [{ id_produto: 1, quantidade: 1, preco_unitario: dec(42) }],
    pagamentos: [{ forma: { _id: 1, descricao: "Pix" }, valor: dec(42) }] }) },
  telefone_invalido: { titulo: "Cliente com telefone inválido", fn: async () => db.collection("clientes").insertOne({
    _id: 990005, nome: "Teste", telefone: "12-9999", cidade: { _id: 1, nome: "Campos do Jordão", uf: "SP" } }) },
  telefone_duplicado: { titulo: "Cliente com telefone já cadastrado (índice único)", fn: async () => {
    const c = await db.collection("clientes").findOne({});
    return db.collection("clientes").insertOne({ _id: 990006, nome: "Teste", telefone: c.telefone, cidade: c.cidade }); } },
  saida_positiva: { titulo: "Saída de estoque com quantidade positiva (RN26)", fn: async () => db.collection("movimentacoes_estoque").insertOne({
    _id: 990007, id_insumo: 1, tipo: "Saída", quantidade: dec(2, 3), data_movimentacao: new Date() }) },
  estoque_negativo: { titulo: "Estoque de insumo negativo", fn: async () => db.collection("insumos").updateOne(
    { _id: 1 }, { $set: { estoque_atual: dec(-1, 3) } }) },
};
app.get("/api/validacao", (req, res) => res.json(Object.entries(TESTES).map(([k, t]) => ({ id: k, titulo: t.titulo }))));
app.post("/api/validacao/:id", async (req, res) => {
  const t = TESTES[req.params.id];
  if (!t) return res.status(404).json({ erro: "Teste inexistente" });
  try { await t.fn(); res.json({ aceito: true, aviso: "ATENÇÃO: a operação foi aceita" }); }
  catch (e) { res.json({ aceito: false, codigo: e.code, nome: e.code === 121 ? "DocumentValidationFailure" : e.code === 11000 ? "DuplicateKey" : e.codeName,
                         mensagem: e.message, detalhes: e.errInfo ? plain(e.errInfo.details) : (e.keyValue || null) }); }
});

// ----------------------------------------------------------------- as 30 consultas do relatório e o console (via mongosh)
function mongosh(js) {
  return new Promise((resolve) => {
    const arq = path.join(os.tmpdir(), `restaurante_${process.pid}_${Date.now()}.js`);
    fs.writeFileSync(arq, js, "utf8");
    const ini = Date.now();
    const p = spawn(MONGOSH, ["--quiet", MONGO_URL, "--file", arq], { windowsHide: true });
    let out = "", err = "";
    p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (err += d));
    p.on("error", (e) => resolve({ erro: "Não foi possível executar o mongosh (" + e.message + "). Ele está no PATH?" }));
    p.on("close", () => {
      fs.unlink(arq, () => {});
      const ms = Date.now() - ini, i = out.lastIndexOf("@@RESULTADO@@");
      if (i < 0) return resolve({ erro: (err || out || "sem saída").trim(), ms });
      try { resolve({ resultado: JSON.parse(out.slice(i + 13)), ms }); } catch (e) { resolve({ erro: out.slice(i + 13), ms }); }
    });
  });
}
const preambulo = (run) => `db = db.getSiblingDB(${JSON.stringify(DB_NAME)});\n${CONSULTAS.helpers}\nlet __r;\n${run}\n` +
  `if (__r && typeof __r.toArray === "function") __r = __r.toArray();\nprint("@@RESULTADO@@" + EJSON.stringify(__r === undefined ? null : __r, { relaxed: true }));\n`;
app.get("/api/consultas", (req, res) => res.json(CONSULTAS.consultas.map(({ run, ...c }) => c)));
app.post("/api/consultas/:n", async (req, res) => {
  const c = CONSULTAS.consultas.find((x) => x.n === Number(req.params.n));
  if (!c) return res.status(404).json({ erro: "Consulta inexistente" });
  res.json(await mongosh(preambulo(c.run)));
});
app.post("/api/console", async (req, res) => {
  const code = String(req.body.code || "").trim();
  if (!code) return res.status(400).json({ erro: "Digite um comando" });
  res.json(await mongosh(preambulo("__r = eval(" + JSON.stringify(code) + ");")));
});

// ----------------------------------------------------------------- restaurar os dados originais do relatório
// Executa novamente 01_estrutura.js e 02_carga.js, para que as 30 consultas voltem a dar os resultados do PDF.
const SCRIPTS = process.env.SCRIPTS_DIR || path.join(__dirname, "..", "nosql", "scripts");
function rodarArquivo(arq) {
  return new Promise((resolve) => {
    const p = spawn(MONGOSH, ["--quiet", MONGO_URL, "--file", arq], { windowsHide: true });
    let err = ""; p.stderr.on("data", (d) => (err += d));
    p.on("error", (e) => resolve(e.message)); p.on("close", (c) => resolve(c === 0 ? null : err || "falhou"));
  });
}
app.post("/api/restaurar", async (req, res) => {
  for (const f of ["01_estrutura.js", "02_carga.js"]) {
    const arq = path.join(SCRIPTS, f);
    if (!fs.existsSync(arq)) return res.status(400).json({ erro: "Script não encontrado: " + arq });
    const e = await rodarArquivo(arq);
    if (e) return res.status(500).json({ erro: f + ": " + e });
  }
  res.json({ ok: true });
});

// ----------------------------------------------------------------- inicialização
(async () => {
  client = new MongoClient(MONGO_URL, { serverSelectionTimeoutMS: 4000 });
  try { await client.connect(); } catch (e) {
    console.error("\n  Não foi possível conectar ao MongoDB em " + MONGO_URL + ". O serviço está rodando?\n");
    process.exit(1);
  }
  db = client.db(DB_NAME);
  const n = await db.collection("comandas").estimatedDocumentCount();
  if (!n) console.warn("  Aviso: o banco '" + DB_NAME + "' está vazio. Rode antes os scripts 01_estrutura.js e 02_carga.js.");
  app.listen(PORT, () => console.log(`\n  RestauranteDB NoSQL rodando em http://localhost:${PORT}  (banco: ${DB_NAME})\n`));
})();

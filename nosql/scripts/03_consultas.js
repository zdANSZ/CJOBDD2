// RestauranteDB NoSQL - 30 consultas do relatório (executar com: mongosh --file 03_consultas.js)
db = db.getSiblingDB("restaurante");

// Expressões reutilizadas nas consultas
const TZ = "-03:00";                       // fuso de Brasília
const OUT_INI = ISODate("2026-10-01T03:00:00Z");
const NOV_INI = ISODate("2026-11-01T03:00:00Z");

// arredondamento comercial (meio para cima) com 2 casas
const arred = (x) => ({ $divide: [{ $trunc: { $add: [
  { $multiply: [x, 100] }, 0.5] } }, 100] });

// subtotal da comanda: soma de quantidade x preço dos itens
const subtotal = { $sum: { $map: { input: "$itens", in: {
  $multiply: ["$$this.quantidade", "$$this.preco_unitario"] } } } };

// total sem entrega: subtotal + taxa de serviço
const totalConsumo = arred({ $multiply: [subtotal,
  { $add: [1, { $divide: ["$taxa_servico", 100] }] }] });

// total da comanda: consumo + taxa de entrega (se houver)
const total = { $add: [totalConsumo,
  { $ifNull: ["$entrega.taxa_entrega", 0] }] };

const mostrar = (titulo, r) => { print("\n=== " + titulo);
  (typeof r.toArray === "function" ? r.toArray() : [].concat(r)).forEach(d => printjson(d)); };

// Consulta 1 - Itens de uma comanda
{
mostrar("Consulta 1 - Itens de uma comanda", db.comandas.aggregate([
  { $match: { _id: 307 } },
  { $unwind: "$itens" },
  { $project: { _id: 0, id_comanda: "$_id",
      categoria: "$itens.categoria", produto: "$itens.produto",
      quantidade: "$itens.quantidade",
      preco_unitario: "$itens.preco_unitario",
      subtotal: { $multiply: ["$itens.quantidade",
                              "$itens.preco_unitario"] } } },
  { $sort: { categoria: 1, produto: 1 } }
]));
}

// Consulta 2 - Produtos que nunca foram vendidos
{
mostrar("Consulta 2 - Produtos que nunca foram vendidos", db.produtos.aggregate([
  { $lookup: { from: "comandas", localField: "_id",
      foreignField: "itens.id_produto",
      pipeline: [{ $limit: 1 }], as: "vendas" } },
  { $match: { vendas: { $size: 0 } } },
  { $project: { _id: 0, id_produto: "$_id", nome: 1,
      categoria: "$categoria.nome", preco_venda: 1,
      ativo: { $cond: ["$ativo", "Sim", "Não"] } } },
  { $sort: { nome: 1 } }
], { collation: { locale: "pt" } }));
}

// Consulta 3 - Faturamento por categoria
{
mostrar("Consulta 3 - Faturamento por categoria", db.comandas.aggregate([
  { $match: { status: "Fechada" } },
  { $unwind: "$itens" },
  { $group: { _id: "$itens.categoria",
      produtos: { $addToSet: "$itens.id_produto" },
      itens: { $sum: "$itens.quantidade" },
      faturamento: { $sum: { $multiply: ["$itens.quantidade",
                                         "$itens.preco_unitario"] } } } },
  { $project: { _id: 0, categoria: "$_id",
      produtos_vendidos: { $size: "$produtos" }, itens: 1,
      faturamento: 1 } },
  { $sort: { faturamento: -1 } }
]));
}

// Consulta 4 - Resumo mensal de atendimento
{
mostrar("Consulta 4 - Resumo mensal de atendimento", db.comandas.aggregate([
  { $match: { status: "Fechada" } },
  { $group: {
      _id: { ano: { $year: { date: "$data_abertura", timezone: TZ } },
             mes: { $month: { date: "$data_abertura", timezone: TZ } } },
      comandas: { $sum: 1 },
      pessoas_salao: { $sum: { $ifNull: ["$qtd_pessoas", 0] } },
      faturamento: { $sum: total },
      ticket: { $avg: total } } },
  { $project: { _id: 0, ano: "$_id.ano", mes: "$_id.mes", comandas: 1,
      pessoas_salao: 1, faturamento: 1, ticket_medio: arred("$ticket") } },
  { $sort: { ano: 1, mes: 1 } }
]));
}

// Consulta 5 - Garçons com mais de 30 comandas em outubro
{
mostrar("Consulta 5 - Garçons com mais de 30 comandas em outubro", db.comandas.aggregate([
  { $match: { status: "Fechada",
      data_abertura: { $gte: OUT_INI, $lt: NOV_INI } } },
  { $lookup: { from: "funcionarios", localField: "atendente._id",
      foreignField: "_id", as: "func" } },
  { $match: { "func.cargo.nome": "Garçom" } },
  { $group: { _id: "$atendente.nome", comandas: { $sum: 1 },
      pessoas: { $sum: "$qtd_pessoas" },
      taxa: { $sum: arred({ $multiply: [subtotal,
                { $divide: ["$taxa_servico", 100] }] }) } } },
  { $match: { comandas: { $gt: 30 } } },
  { $project: { _id: 0, garcom: "$_id", comandas: 1, pessoas: 1,
      taxa_servico_gerada: "$taxa" } },
  { $sort: { comandas: -1 } }
]));
}

// Consulta 6 - Produtos mais caros que a média da categoria
{
mostrar("Consulta 6 - Produtos mais caros que a média da categoria", db.produtos.aggregate([
  { $match: { ativo: true } },
  { $setWindowFields: { partitionBy: "$categoria._id",
      output: { media: { $avg: "$preco_venda",
                         window: { documents: ["unbounded", "unbounded"] } } } } },
  { $match: { $expr: { $gt: ["$preco_venda", "$media"] } } },
  { $project: { _id: 0, categoria: "$categoria.nome", nome: 1,
      preco_venda: 1, media_categoria: arred("$media") } },
  { $sort: { categoria: 1, preco_venda: -1 } }
]));
}

// Consulta 7 - Clientes sem visitas em outubro
{
mostrar("Consulta 7 - Clientes sem visitas em outubro", db.clientes.aggregate([
  { $lookup: { from: "comandas", localField: "_id",
      foreignField: "id_cliente", as: "v",
      pipeline: [{ $group: { _id: null,
        ultima: { $max: "$data_abertura" },
        outubro: { $sum: { $cond: [{ $and: [
          { $gte: ["$data_abertura", OUT_INI] },
          { $lt: ["$data_abertura", NOV_INI] }] }, 1, 0] } } } }] } },
  { $unwind: { path: "$v", preserveNullAndEmptyArrays: true } },
  { $match: { "v.outubro": { $not: { $gt: 0 } } } },
  { $project: { _id: 0, nome: 1,
      cidade: { $concat: ["$cidade.nome", "/", "$cidade.uf"] },
      data_cadastro: { $dateToString: { date: "$data_cadastro",
                       format: "%Y-%m-%d", timezone: TZ } },
      ultima_visita: { $dateToString: { date: "$v.ultima",
                       format: "%Y-%m-%d", timezone: TZ } } } },
  { $sort: { ultima_visita: 1 } }
]));
}

// Consulta 8 - Fornecedores de insumos de fondues e de sobremesas
{
mostrar("Consulta 8 - Fornecedores de insumos de fondues e de sobremesas", db.produtos.aggregate([
  { $match: { "categoria.nome": { $in: ["Fondues", "Sobremesas"] } } },
  { $unwind: "$ficha_tecnica" },
  { $lookup: { from: "insumos", localField: "ficha_tecnica.id_insumo",
      foreignField: "_id", as: "ins" } },
  { $unwind: "$ins" },
  { $group: { _id: "$ins.id_fornecedor",
      categorias: { $addToSet: "$categoria.nome" } } },
  { $match: { categorias: { $all: ["Fondues", "Sobremesas"] } } },
  { $lookup: { from: "fornecedores", localField: "_id",
      foreignField: "_id", as: "f" } },
  { $unwind: "$f" },
  { $project: { _id: 0, razao_social: "$f.razao_social",
      cidade: "$f.cidade.nome" } },
  { $sort: { razao_social: 1 } }
], { collation: { locale: "pt" } }));
}

// Consulta 9 - Comparecimento das reservas por área
{
mostrar("Consulta 9 - Comparecimento das reservas por área", db.reservas.aggregate([
  { $match: { status: { $ne: "Confirmada" } } },
  { $lookup: { from: "mesas", localField: "id_mesa",
      foreignField: "_id", as: "mesa" } },
  { $unwind: "$mesa" },
  { $group: { _id: "$mesa.area.nome", reservas: { $sum: 1 },
      realizadas: { $sum: { $cond: [{ $eq: ["$status", "Realizada"] }, 1, 0] } },
      canceladas: { $sum: { $cond: [{ $eq: ["$status", "Cancelada"] }, 1, 0] } },
      no_show: { $sum: { $cond: [{ $eq: ["$status", "Não compareceu"] }, 1, 0] } } } },
  { $project: { _id: 0, area: "$_id", reservas: 1, realizadas: 1,
      canceladas: 1, no_show: 1,
      comparecimento_pct: { $round: [{ $multiply: [100,
        { $divide: ["$realizadas", "$reservas"] }] }, 2] } } },
  { $sort: { comparecimento_pct: -1 } }
]));
}

// Consulta 10 - Ticket médio por dia da semana
{
mostrar("Consulta 10 - Ticket médio por dia da semana", db.comandas.aggregate([
  { $match: { status: "Fechada" } },
  { $group: { _id: { $isoDayOfWeek: { date: "$data_abertura",
                                       timezone: TZ } },
      comandas: { $sum: 1 }, ticket: { $avg: total } } },
  { $sort: { _id: 1 } },
  { $project: { _id: 0,
      dia: { $arrayElemAt: [["", "Segunda-feira", "Terça-feira",
        "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado",
        "Domingo"], "$_id"] },
      comandas: 1, ticket_medio: arred("$ticket") } }
]));
}

// Consulta 11 - Os dois produtos mais vendidos de cada categoria
{
mostrar("Consulta 11 - Os dois produtos mais vendidos de cada categoria", db.comandas.aggregate([
  { $match: { status: "Fechada" } },
  { $unwind: "$itens" },
  { $group: { _id: { categoria: "$itens.categoria",
                     produto: "$itens.produto" },
      qtd: { $sum: "$itens.quantidade" } } },
  { $group: { _id: "$_id.categoria", top: { $topN: { n: 2,
      sortBy: { qtd: -1, "_id.produto": 1 },
      output: { produto: "$_id.produto", qtd: "$qtd" } } } } },
  { $unwind: { path: "$top", includeArrayIndex: "i" } },
  { $project: { _id: 0, categoria: "$_id", posicao: { $toInt: { $add: ["$i", 1] } },
      produto: "$top.produto", qtd_vendida: "$top.qtd" } },
  { $sort: { categoria: 1, posicao: 1 } }
], { collation: { locale: "pt" } }));
}

// Consulta 12 - Ranking de garçons por faturamento
{
mostrar("Consulta 12 - Ranking de garçons por faturamento", db.comandas.aggregate([
  { $match: { status: "Fechada", tipo: "Salão" } },
  { $group: { _id: "$atendente.nome", comandas: { $sum: 1 },
      faturamento: { $sum: total } } },
  { $setWindowFields: { sortBy: { faturamento: -1 },
      output: { posicao: { $rank: {} },
        geral: { $sum: "$faturamento",
                 window: { documents: ["unbounded", "unbounded"] } } } } },
  { $project: { _id: 0, posicao: 1, garcom: "$_id", comandas: 1,
      faturamento: 1, participacao_pct: arred({ $multiply: [100,
        { $divide: ["$faturamento", "$geral"] }] }) } }
]));
}

// Consulta 13 - Satisfação dos clientes por garçom
{
mostrar("Consulta 13 - Satisfação dos clientes por garçom", db.comandas.aggregate([
  { $match: { avaliacao: { $exists: true } } },
  { $group: { _id: "$atendente.nome", avaliacoes: { $sum: 1 },
      comida: { $avg: "$avaliacao.nota_comida" },
      atendimento: { $avg: "$avaliacao.nota_atendimento" },
      criticas: { $sum: { $cond: [{ $or: [
        { $lte: ["$avaliacao.nota_comida", 3] },
        { $lte: ["$avaliacao.nota_atendimento", 3] }] }, 1, 0] } } } },
  { $setWindowFields: { sortBy: { atendimento: -1 },
      output: { posicao: { $denseRank: {} } } } },
  { $project: { _id: 0, posicao: 1, garcom: "$_id", avaliacoes: 1,
      media_comida: arred("$comida"),
      media_atendimento: arred("$atendimento"),
      criticas_pct: arred({ $multiply: [100,
        { $divide: ["$criticas", "$avaliacoes"] }] }) } },
  { $sort: { posicao: 1, garcom: 1 } }
], { collation: { locale: "pt" } }));
}

// Consulta 14 - Variação semanal do faturamento
{
mostrar("Consulta 14 - Variação semanal do faturamento", db.comandas.aggregate([
  { $match: { status: "Fechada" } },
  { $group: { _id: { $isoWeek: { date: "$data_abertura", timezone: TZ } },
      inicio: { $min: "$data_abertura" }, fim: { $max: "$data_abertura" },
      faturamento: { $sum: total } } },
  { $setWindowFields: { sortBy: { _id: 1 }, output: {
      anterior: { $shift: { output: "$faturamento", by: -1 } } } } },
  { $project: { _id: 0, semana: "$_id",
      primeiro_dia: { $dateToString: { date: "$inicio",
                      format: "%Y-%m-%d", timezone: TZ } },
      ultimo_dia: { $dateToString: { date: "$fim",
                    format: "%Y-%m-%d", timezone: TZ } },
      faturamento: 1, semana_anterior: "$anterior",
      variacao_pct: { $round: [{ $multiply: [100, { $divide: [
        { $subtract: ["$faturamento", "$anterior"] }, "$anterior"] }] }, 2] } } }
]));
}

// Consulta 15 - Insumos abaixo do estoque mínimo
{
mostrar("Consulta 15 - Insumos abaixo do estoque mínimo", db.insumos.aggregate([
  { $match: { $expr: { $lt: ["$estoque_atual", "$estoque_minimo"] } } },
  { $lookup: { from: "fornecedores", localField: "id_fornecedor",
      foreignField: "_id", as: "f" } },
  { $unwind: "$f" },
  { $set: { qtd_comprar: { $subtract: [
      { $multiply: ["$estoque_minimo", 2] }, "$estoque_atual"] } } },
  { $project: { _id: 0, insumo: "$nome", un: "$unidade.sigla",
      estoque_atual: 1, estoque_minimo: 1, qtd_comprar: 1,
      custo_estimado: arred({ $multiply: ["$qtd_comprar",
                                          "$custo_unitario"] }),
      fornecedor: "$f.razao_social", telefone: "$f.telefone" } },
  { $sort: { custo_estimado: -1 } }
]));
}

// Consulta 16 - Custo e margem de contribuição dos produtos
{
mostrar("Consulta 16 - Custo e margem de contribuição dos produtos", db.produtos.aggregate([
  { $match: { ativo: true } },
  { $unwind: "$ficha_tecnica" },
  { $lookup: { from: "insumos", localField: "ficha_tecnica.id_insumo",
      foreignField: "_id", as: "ins" } },
  { $unwind: "$ins" },
  { $group: { _id: "$_id", produto: { $first: "$nome" },
      preco_venda: { $first: "$preco_venda" },
      custo: { $sum: { $multiply: ["$ficha_tecnica.quantidade",
                                   "$ins.custo_unitario"] } } } },
  { $project: { _id: 0, produto: 1, preco_venda: 1, custo: arred("$custo"),
      margem_pct: arred({ $multiply: [100, { $divide: [
        { $subtract: ["$preco_venda", "$custo"] }, "$preco_venda"] }] }) } },
  { $sort: { margem_pct: 1, produto: 1 } },
  { $limit: 10 }
], { collation: { locale: "pt" } }));
}

// Consulta 17 - Ficha técnica dos fondues e das massas
{
mostrar("Consulta 17 - Ficha técnica dos fondues e das massas", db.produtos.aggregate([
  { $match: { "categoria.nome": { $in: ["Fondues", "Massas e Risotos"] } } },
  { $project: { _id: 0, categoria: "$categoria.nome", produto: "$nome",
      receita: { $reduce: {
        input: { $sortArray: { input: "$ficha_tecnica",
                               sortBy: { insumo: 1 } } },
        initialValue: "",
        in: { $concat: ["$$value",
          { $cond: [{ $eq: ["$$value", ""] }, "", ", "] },
          "$$this.insumo", " (",
          { $replaceAll: { input: { $toString: {
              $toDouble: "$$this.quantidade" } },
              find: ".", replacement: "," } },
          " ", "$$this.unidade", ")"] } } } } },
  { $sort: { categoria: 1, produto: 1 } }
], { collation: { locale: "pt" } }));
}

// Consulta 18 - Recebimentos por forma de pagamento
{
mostrar("Consulta 18 - Recebimentos por forma de pagamento", db.comandas.aggregate([
  { $unwind: "$pagamentos" },
  { $group: { _id: "$pagamentos.forma.descricao",
      transacoes: { $sum: 1 }, bruto: { $sum: "$pagamentos.valor" },
      taxa: { $sum: { $multiply: ["$pagamentos.valor",
        { $divide: ["$pagamentos.forma.taxa_operadora", 100] }] } } } },
  { $setWindowFields: { output: { geral: { $sum: "$bruto",
      window: { documents: ["unbounded", "unbounded"] } } } } },
  { $project: { _id: 0, forma: "$_id", transacoes: 1, bruto: 1,
      taxa_operadora: arred("$taxa"),
      liquido: arred({ $subtract: ["$bruto", "$taxa"] }),
      participacao_pct: arred({ $multiply: [100,
        { $divide: ["$bruto", "$geral"] }] }) } },
  { $sort: { bruto: -1 } }
]));
}

// Consulta 19 - Desempenho das entregas por bairro
{
mostrar("Consulta 19 - Desempenho das entregas por bairro", db.comandas.aggregate([
  { $match: { entrega: { $exists: true } } },
  { $group: { _id: "$entrega.endereco.bairro", entregas: { $sum: 1 },
      total: { $avg: { $dateDiff: { startDate: "$data_abertura",
        endDate: "$entrega.data_entrega", unit: "minute" } } },
      deslocamento: { $avg: { $dateDiff: {
        startDate: "$entrega.data_saida",
        endDate: "$entrega.data_entrega", unit: "minute" } } },
      taxa: { $max: "$entrega.taxa_entrega" },
      arrecadado: { $sum: "$entrega.taxa_entrega" } } },
  { $project: { _id: 0, bairro: "$_id", entregas: 1,
      tempo_total_min: { $trunc: "$total" },
      deslocamento_min: { $trunc: "$deslocamento" },
      taxa: 1, taxas_arrecadadas: "$arrecadado" } },
  { $sort: { entregas: -1, bairro: 1 } }
]));
}

// Consulta 20 - Clientes que mais gastaram
{
mostrar("Consulta 20 - Clientes que mais gastaram", db.comandas.aggregate([
  { $match: { status: "Fechada", id_cliente: { $ne: null } } },
  { $group: { _id: "$id_cliente", visitas: { $sum: 1 },
      total_gasto: { $sum: total },
      medio: { $avg: total } } },
  { $lookup: { from: "clientes", localField: "_id",
      foreignField: "_id", as: "c" } },
  { $unwind: "$c" },
  { $project: { _id: 0, cliente: "$c.nome", cidade: "$c.cidade.nome",
      visitas: 1, total_gasto: 1, gasto_medio: arred("$medio") } },
  { $sort: { total_gasto: -1, cliente: 1 } },
  { $limit: 10 }
], { collation: { locale: "pt" } }));
}

// Consulta 21 - Compras por fornecedor no período
{
mostrar("Consulta 21 - Compras por fornecedor no período", db.compras.aggregate([
  { $project: { id_fornecedor: 1, insumos: "$itens.id_insumo",
      valor: { $sum: { $map: { input: "$itens", in: { $multiply: [
        "$$this.quantidade", "$$this.custo_unitario"] } } } } } },
  { $group: { _id: "$id_fornecedor", notas: { $sum: 1 },
      insumos: { $push: "$insumos" },
      total: { $sum: "$valor" }, media: { $avg: "$valor" } } },
  { $lookup: { from: "fornecedores", localField: "_id",
      foreignField: "_id", as: "f" } },
  { $unwind: "$f" },
  { $project: { _id: 0, fornecedor: "$f.razao_social", notas: 1,
      insumos: { $size: { $reduce: { input: "$insumos", initialValue: [],
        in: { $setUnion: ["$$value", "$$this"] } } } },
      total_comprado: arred("$total"), media_por_nota: arred("$media") } },
  { $sort: { total_comprado: -1 } }
]));
}

// Consulta 22 - Faturamento por categoria e mês
{
mostrar("Consulta 22 - Faturamento por categoria e mês", db.comandas.aggregate([
  { $match: { status: "Fechada" } },
  { $unwind: "$itens" },
  { $set: { mes: { $month: { date: "$data_abertura", timezone: TZ } },
      valor: { $multiply: ["$itens.quantidade", "$itens.preco_unitario"] } } },
  { $group: { _id: "$itens.categoria",
      setembro: { $sum: { $cond: [{ $eq: ["$mes", 9] }, "$valor", 0] } },
      outubro: { $sum: { $cond: [{ $eq: ["$mes", 10] }, "$valor", 0] } } } },
  { $project: { _id: 0, categoria: "$_id", setembro: 1, outubro: 1,
      diferenca: { $subtract: ["$outubro", "$setembro"] } } },
  { $sort: { outubro: -1 } }
]));
}

// Consulta 23 - Produtos pedidos juntos com mais frequência
{
mostrar("Consulta 23 - Produtos pedidos juntos com mais frequência", db.comandas.aggregate([
  { $match: { status: "Fechada" } },
  { $project: { a: "$itens", b: "$itens" } },
  { $unwind: "$a" },
  { $unwind: "$b" },
  { $match: { $expr: { $lt: ["$a.id_produto", "$b.id_produto"] } } },
  { $group: { _id: { a: "$a.produto", b: "$b.produto" },
      juntos: { $sum: 1 } } },
  { $project: { _id: 0, produto_a: "$_id.a", produto_b: "$_id.b",
      comandas_juntos: "$juntos" } },
  { $sort: { comandas_juntos: -1, produto_a: 1, produto_b: 1 } },
  { $limit: 10 }
], { collation: { locale: "pt" } }));
}

// Consulta 24 - Segmentação de clientes em quartis de gasto
{
mostrar("Consulta 24 - Segmentação de clientes em quartis de gasto", db.comandas.aggregate([
  { $match: { status: "Fechada", id_cliente: { $ne: null } } },
  { $group: { _id: "$id_cliente", total_gasto: { $sum: total } } },
  { $setWindowFields: { sortBy: { total_gasto: -1 }, output: {
      n: { $documentNumber: {} },
      qtd: { $count: {}, window: { documents: ["unbounded", "unbounded"] } } } } },
  { $set: { quartil: { $let: {
      vars: { t: { $floor: { $divide: ["$qtd", 4] } },
              r: { $mod: ["$qtd", 4] } },
      in: { $cond: [
        { $lte: ["$n", { $multiply: ["$$r", { $add: ["$$t", 1] }] }] },
        { $ceil: { $divide: ["$n", { $add: ["$$t", 1] }] } },
        { $add: ["$$r", { $ceil: { $divide: [{ $subtract: ["$n",
          { $multiply: ["$$r", { $add: ["$$t", 1] }] }] }, "$$t"] } }] }] } } } } },
  { $lookup: { from: "clientes", localField: "_id",
      foreignField: "_id", as: "c" } },
  { $project: { _id: 0, nome: { $first: "$c.nome" }, total_gasto: 1,
      quartil: 1, segmento: { $switch: { branches: [
        { case: { $eq: ["$quartil", 1] }, then: "Ouro" },
        { case: { $eq: ["$quartil", 2] }, then: "Prata" },
        { case: { $eq: ["$quartil", 3] }, then: "Bronze" }],
        default: "Ocasional" } } } },
  { $sort: { total_gasto: -1 } }
]));
}

// Consulta 25 - Saldo semanal de estoque de um insumo
{
const gruyere = db.insumos.findOne({ nome: "Queijo Gruyère" })._id;
mostrar("Consulta 25 - Saldo semanal de estoque de um insumo", db.movimentacoes_estoque.aggregate([
  { $match: { id_insumo: gruyere } },
  { $group: { _id: { $isoWeek: { date: "$data_movimentacao",
                                 timezone: TZ } },
      inicio: { $min: "$data_movimentacao" },
      ajustes: { $sum: { $cond: [{ $eq: ["$tipo", "Ajuste"] }, "$quantidade", 0] } },
      entradas: { $sum: { $cond: [{ $eq: ["$tipo", "Entrada"] }, "$quantidade", 0] } },
      saidas: { $sum: { $cond: [{ $eq: ["$tipo", "Saída"] }, "$quantidade", 0] } } } },
  { $setWindowFields: { sortBy: { _id: 1 }, output: { saldo: {
      $sum: { $add: ["$ajustes", "$entradas", "$saidas"] },
      window: { documents: ["unbounded", "current"] } } } } },
  { $project: { _id: 0, semana: "$_id", inicio: { $dateToString: {
      date: "$inicio", format: "%Y-%m-%d", timezone: TZ } },
      ajustes: 1, entradas: 1, saidas: 1, saldo: 1 } }
]));
}

// Consulta 26 - Agenda de contatos locais
{
mostrar("Consulta 26 - Agenda de contatos locais", db.clientes.aggregate([
  { $match: { "cidade.nome": "Campos do Jordão" } },
  { $project: { _id: 0, tipo: { $literal: "Cliente" }, nome: 1,
      telefone: 1, email: { $ifNull: ["$email", "(sem e-mail)"] } } },
  { $unionWith: { coll: "fornecedores", pipeline: [
      { $match: { "cidade.nome": "Campos do Jordão" } },
      { $project: { _id: 0, tipo: { $literal: "Fornecedor" },
          nome: "$razao_social", telefone: 1,
          email: { $ifNull: ["$email", "(sem e-mail)"] } } }] } },
  { $sort: { tipo: 1, nome: 1 } }
], { collation: { locale: "pt" } }));
}

// Consulta 27 - Painel de um dia de funcionamento
{
mostrar("Consulta 27 - Painel de um dia de funcionamento", db.comandas.aggregate([
  { $match: { status: "Fechada", data_abertura: {
      $gte: ISODate("2026-10-17T03:00:00Z"),
      $lt: ISODate("2026-10-18T03:00:00Z") } } },
  { $facet: {
      resumo: [{ $group: { _id: null, comandas: { $sum: 1 },
        pessoas: { $sum: { $ifNull: ["$qtd_pessoas", 0] } },
        faturamento: { $sum: total } } }, { $unset: "_id" }],
      por_tipo: [{ $group: { _id: "$tipo", comandas: { $sum: 1 },
        faturamento: { $sum: total } } }, { $sort: { _id: 1 } }],
      por_forma: [{ $unwind: "$pagamentos" },
        { $group: { _id: "$pagamentos.forma.descricao",
          valor: { $sum: "$pagamentos.valor" } } },
        { $sort: { valor: -1 } }] } }
]));
}

// Consulta 28 - Baixa de estoque ao lançar um item
{
const prod = db.produtos.findOne({ nome: "Fondue de Queijo" });
const qtd = 2;
const antes = db.insumos.find({ _id: { $in:
  prod.ficha_tecnica.map(f => f.id_insumo) } }).toArray();
db.comandas.updateOne({ _id: 421, status: "Aberta" }, { $push: { itens: {
  _id: 9001, id_produto: prod._id, produto: prod.nome,
  categoria: prod.categoria.nome, quantidade: qtd,
  preco_unitario: prod.preco_venda, observacao: null } } });
const baixas = prod.ficha_tecnica.map(f => ({ id_insumo: f.id_insumo,
  q: Decimal128.fromString((-qtd * Number(f.quantidade)).toFixed(3)) }));
db.insumos.bulkWrite(baixas.map(b => ({ updateOne: {
  filter: { _id: b.id_insumo }, update: { $inc: { estoque_atual: b.q } } } })));
db.movimentacoes_estoque.insertMany(baixas.map((b, i) => ({
  _id: 90001 + i, id_insumo: b.id_insumo, tipo: "Saída",
  quantidade: b.q, data_movimentacao: new Date(), origem: "Comanda 421" })));
const resultado = antes.map(a => ({ insumo: a.nome,
  estoque_antes: a.estoque_atual,
  estoque_depois: db.insumos.findOne({ _id: a._id }).estoque_atual,
  movimentacao: baixas.find(b => b.id_insumo === a._id).q,
  origem: "Comanda 421" })).sort((x, y) => x.insumo.localeCompare(y.insumo));
// desfaz a demonstração
db.comandas.updateOne({ _id: 421 }, { $pull: { itens: { _id: 9001 } } });
db.insumos.bulkWrite(baixas.map(b => ({ updateOne: { filter: { _id: b.id_insumo },
  update: { $inc: { estoque_atual: Decimal128.fromString(
    (-Number(b.q)).toFixed(3)) } } } })));
db.movimentacoes_estoque.deleteMany({ _id: { $gte: 90001 } });
mostrar("Consulta 28 - Baixa de estoque ao lançar um item", resultado);
}

// Consulta 29 - Validação de esquema e índices únicos
{
const testes = [];
try {
  db.comandas.insertOne({ _id: 9999, tipo: "Drive-thru", status: "Fechada",
    taxa_servico: Decimal128.fromString("10.00"), data_abertura: new Date(),
    atendente: { _id: 1, nome: "Teste" },
    itens: [{ id_produto: 1, quantidade: 1,
              preco_unitario: Decimal128.fromString("42.00") }],
    avaliacao: { nota_comida: 6, nota_atendimento: 5 } });
} catch (e) {
  const campos = [];
  const procura = (o) => { if (o && typeof o === "object") {
    (o.propertiesNotSatisfied || []).forEach(p => campos.push(p.propertyName));
    Object.values(o).forEach(procura); } };
  procura(e.errInfo);
  testes.push({ operacao: "Comanda inválida", codigo: e.code,
    erro: e.errmsg, campos: campos.join(", ") });
}
try {
  db.clientes.insertOne({ _id: 999, nome: "Teste", telefone: "12991230001",
    cidade: { _id: 1, nome: "Campos do Jordão", uf: "SP" } });
} catch (e) {
  testes.push({ operacao: "Telefone repetido", codigo: e.code,
    erro: e.errmsg.split(" dup key")[0], campos: "telefone" });
}
mostrar("Consulta 29 - Validação de esquema e índices únicos", testes);
}

// Consulta 30 - Uso de índice na consulta por período
{
const filtro = { data_abertura: { $gte: ISODate("2026-10-12T03:00:00Z"),
                                  $lt: ISODate("2026-10-19T03:00:00Z") } };
const plano = (exp) => {
  const s = exp.executionStats;
  let est = exp.queryPlanner.winningPlan;
  while (est.inputStage) est = est.inputStage;
  return { estrategia: est.stage, indice: est.indexName || "-",
    chaves_examinadas: s.totalKeysExamined,
    documentos_examinados: s.totalDocsExamined,
    retornados: s.nReturned };
};
const comparacao = [
  plano(db.comandas.find(filtro).explain("executionStats")),
  plano(db.comandas.find(filtro).hint({ $natural: 1 })
          .explain("executionStats"))
];
mostrar("Consulta 30 - Uso de índice na consulta por período", comparacao);
}

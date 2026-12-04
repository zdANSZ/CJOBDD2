// RestauranteDB NoSQL - interface (JavaScript puro, sem frameworks)
const $ = (s, el = document) => el.querySelector(s);
const main = $("#main");
const brl = (v) => (v == null ? "–" : Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));
const n3 = (v) => (v == null ? "–" : Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 3, maximumFractionDigits: 3 }));
const dt = (s) => (s ? new Date(s).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) : "–");
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
let AUX = null;

async function api(url, opt = {}) {
  const r = await fetch(url, { headers: { "Content-Type": "application/json" }, ...opt,
    body: opt.body ? JSON.stringify(opt.body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw j;
  return j;
}
function toast(msg, tipo = "") {
  const d = document.createElement("div"); d.className = tipo; d.innerHTML = msg; $("#toast").append(d);
  setTimeout(() => d.remove(), 5000);
}
function abrirModal(html) { $("#modalBody").innerHTML = html; $("#modal").classList.remove("hidden"); }
function fecharModal() { $("#modal").classList.add("hidden"); }
// mostra o erro devolvido pelo servidor; erros de validação abrem os detalhes do MongoDB
function erro(e) {
  if (e && e.tipo === "validacao") {
    abrirModal(`<h2>❌ O MongoDB rejeitou a gravação</h2><div class="rej">${esc(e.erro)}</div>
      <p class="sub">Detalhes devolvidos pelo servidor (<code>errInfo.details</code>): a regra de validação que falhou.</p>
      <pre>${esc(JSON.stringify(e.detalhes, null, 2))}</pre>`);
  } else toast("⚠ " + esc((e && e.erro) || e), "err");
}
async function aux(force) { if (!AUX || force) AUX = await api("/api/aux"); return AUX; }
const opts = (arr, val, txt, sel) => arr.map((x) => `<option value="${x[val]}" ${sel == x[val] ? "selected" : ""}>${esc(typeof txt === "function" ? txt(x) : x[txt])}</option>`).join("");
const fmtEJSON = (v) => (v && typeof v === "object" ? ("$numberDecimal" in v ? v.$numberDecimal : "$date" in v ? dt(v.$date) : null) : null);
function celula(v) {
  if (v == null) return '<span style="color:#b5aca2">null</span>';
  const e = fmtEJSON(v); if (e != null) return esc(e);
  if (Array.isArray(v)) return `<span class="tag">[${v.length}]</span>`;
  if (typeof v === "object") return `<code style="font-size:11px">${esc(JSON.stringify(v).slice(0, 80))}${JSON.stringify(v).length > 80 ? "…" : ""}</code>`;
  if (typeof v === "string" && /^\d{4}-\d\d-\d\dT/.test(v)) return dt(v);
  return esc(v);
}
function tabela(rows) {
  if (!rows || !rows.length) return '<div class="empty">Nenhum documento retornado.</div>';
  if (typeof rows[0] !== "object") return `<pre class="light">${esc(JSON.stringify(rows, null, 2))}</pre>`;
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const isNum = (c) => rows.every((r) => r[c] == null || typeof r[c] === "number" || (r[c] && r[c].$numberDecimal));
  return `<div class="scroll"><table><thead><tr>${cols.map((c) => `<th class="${isNum(c) ? "n" : ""}">${esc(c)}</th>`).join("")}</tr></thead>
    <tbody>${rows.map((r) => `<tr>${cols.map((c) => `<td class="${isNum(c) ? "n" : ""}">${celula(r[c])}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}

// ============================================================== PAINEL
async function vPainel() {
  const r = await api("/api/resumo");
  const max = Math.max(...r.porDia.map((d) => d.total), 1);
  main.innerHTML = `<h1>Painel do restaurante</h1><p class="sub">Dados lidos em tempo real do banco <b>${r.banco}</b> no MongoDB ${r.versao}.</p>
  <div class="grid g4">
    <div class="card kpi"><div class="l">Faturamento registrado</div><div class="v">${brl(r.faturamento)}</div><div class="s">${r.comandasFechadas} comandas fechadas</div></div>
    <div class="card kpi"><div class="l">Comandas abertas</div><div class="v">${r.abertas}</div><div class="s"><a href="#" onclick="ir('comandas');return false">abrir comandas →</a></div></div>
    <div class="card kpi"><div class="l">Insumos abaixo do mínimo</div><div class="v" style="color:${r.estoqueBaixo ? "var(--bad)" : "var(--ok)"}">${r.estoqueBaixo}</div><div class="s"><a href="#" onclick="ir('estoque');return false">ver estoque →</a></div></div>
    <div class="card kpi"><div class="l">Avaliação média</div><div class="v">${r.avaliacao ? r.avaliacao.comida.toFixed(2) : "–"} ★</div><div class="s">comida · atendimento ${r.avaliacao ? r.avaliacao.atend.toFixed(2) : "–"} (${r.avaliacao ? r.avaliacao.n : 0} avaliações)</div></div>
  </div>
  <div class="grid g32" style="margin-top:16px">
    <div class="card"><h2>Faturamento por dia (últimos 14 dias com movimento)</h2>
      <div class="bars">${r.porDia.map((d) => `<div style="height:${(d.total / max) * 100}%" data-t="${brl(d.total)}"><span>${d._id.slice(8)}/${d._id.slice(5, 7)}</span></div>`).join("")}</div><div style="height:22px"></div></div>
    <div class="card"><h2>Produtos mais vendidos</h2><table>${r.topProdutos.map((p, i) => `<tr><td>${i + 1}. ${esc(p._id)}</td><td class="n"><b>${p.qtd}</b></td></tr>`).join("")}</table></div>
  </div>
  <div class="card" style="margin-top:16px"><h2>Coleções do banco</h2><div class="chips">${r.colecoes.map((c) =>
    `<span class="tag" style="cursor:pointer" onclick="ir('colecoes','${c.nome}')">${c.nome} · ${c.documentos.toLocaleString("pt-BR")}</span>`).join("")}</div>
    <div class="row" style="margin-top:14px;align-items:center"><p class="sub" style="margin:0">Os cadastros e comandas feitos na demonstração alteram o banco. Para as 30 consultas voltarem aos resultados do relatório, restaure os dados originais.</p>
    <div style="flex:0"><button class="btn sec" style="white-space:nowrap" onclick="restaurar(this)">↺ Restaurar dados originais</button></div></div>
    <p class="sub" style="margin:12px 0 0">Modo do servidor: ${r.replicaSet ? `conjunto de réplicas <b>${r.replicaSet}</b> (transações disponíveis)` : "servidor único (standalone)"}</p></div>`;
}

async function restaurar(btn) {
  if (!confirm("Recriar o banco com os dados originais do relatório? Os cadastros feitos na demonstração serão apagados.")) return;
  btn.disabled = true; btn.textContent = "restaurando…";
  try { await api("/api/restaurar", { method: "POST" }); AUX = null; toast("✔ Banco restaurado com os dados originais", "ok"); vPainel(); }
  catch (e) { erro(e); btn.disabled = false; btn.textContent = "↺ Restaurar dados originais"; }
}

// ============================================================== COMANDAS
let comandaSel = null;
async function vComandas() {
  const [abertas, ultimas] = await Promise.all([api("/api/comandas?status=Aberta&limit=50"), api("/api/comandas?limit=8")]);
  main.innerHTML = `<div class="row" style="align-items:center"><div><h1>Comandas</h1><p class="sub">Abrir, lançar itens (com baixa automática de estoque) e fechar com pagamento.</p></div>
    <div style="flex:0"><button class="btn" onclick="novaComanda()">+ Nova comanda</button></div></div>
  <div class="grid g23"><div>
    <div class="card"><h2>Abertas (${abertas.length})</h2><div class="list">${abertas.length ? abertas.map((c) => `
      <div class="cmd ${comandaSel == c._id ? "on" : ""}" onclick="verComanda(${c._id})"><div class="t"><span>#${c._id} · ${c.tipo}${c.mesa ? " · Mesa " + c.mesa.numero : ""}</span><span>${brl(c.total)}</span></div>
      <div class="m">${esc(c.atendente.nome)} · ${c.itens.length} ite${c.itens.length > 1 ? "ns" : "m"} · aberta ${dt(c.data_abertura)}</div></div>`).join("") : '<div class="empty">Nenhuma comanda aberta.</div>'}</div></div>
    <div class="card" style="margin-top:16px"><h2>Movimento recente</h2><table>${ultimas.map((c) => `<tr class="click" onclick="verComanda(${c._id})"><td>#${c._id}</td><td>${c.tipo}</td>
      <td><span class="tag ${c.status === "Fechada" ? "ok" : c.status === "Aberta" ? "warn" : "bad"}">${c.status}</span></td><td class="n">${brl(c.total)}</td></tr>`).join("")}</table></div>
  </div><div id="det" class="card"><div class="empty">Selecione uma comanda para ver os detalhes.</div></div></div>`;
  if (comandaSel) verComanda(comandaSel);
}
async function verComanda(id) {
  comandaSel = id; document.querySelectorAll(".cmd").forEach((e) => e.classList.toggle("on", e.textContent.startsWith("#" + id + " ")));
  const [c, a] = await Promise.all([api("/api/comandas/" + id), aux()]);
  const aberta = c.status === "Aberta";
  $("#det").innerHTML = `<div class="row" style="align-items:center"><h2 style="margin:0">Comanda #${c._id} <span class="tag ${aberta ? "warn" : c.status === "Fechada" ? "ok" : "bad"}">${c.status}</span></h2>
      <div style="flex:0;white-space:nowrap"><button class="btn sec sm" onclick="verDoc(${c._id})">ver documento JSON</button></div></div>
    <p class="sub" style="margin:6px 0 12px">${c.tipo}${c.mesa ? ` · Mesa ${c.mesa.numero} (${c.mesa.area})` : ""} · ${esc(c.atendente.nome)}${c.cliente ? " · Cliente: " + esc(c.cliente.nome) : ""} · aberta ${dt(c.data_abertura)}</p>
    <table><thead><tr><th>Produto</th><th class="n">Qtd</th><th class="n">Unitário</th><th class="n">Subtotal</th></tr></thead><tbody>
    ${c.itens.map((i) => `<tr><td>${esc(i.produto)}${i.observacao ? `<div class="sub" style="margin:0">${esc(i.observacao)}</div>` : ""}</td><td class="n">${i.quantidade}</td><td class="n">${brl(i.preco_unitario)}</td><td class="n">${brl(i.quantidade * i.preco_unitario)}</td></tr>`).join("")}
    <tr><td colspan="3">Subtotal</td><td class="n">${brl(c.subtotal)}</td></tr>
    <tr><td colspan="3">Taxa de serviço (${c.taxa_servico}%)${c.entrega ? " + entrega" : ""}</td><td class="n">${brl(c.total - c.subtotal)}</td></tr>
    <tr><td colspan="3"><b>Total</b></td><td class="n"><b>${brl(c.total)}</b></td></tr></tbody></table>
    ${aberta ? `<h2 style="margin-top:18px">Lançar item</h2><div class="row">
      <div style="flex:3"><select id="itProd">${opts(a.produtos, "_id", (p) => `${p.categoria.nome} · ${p.nome} — ${brl(p.preco_venda)}`)}</select></div>
      <div><input id="itQtd" type="number" min="1" value="1"></div><div style="flex:2"><input id="itObs" placeholder="observação"></div>
      <div style="flex:0"><button class="btn" onclick="lancarItem(${c._id})">Lançar</button></div></div>
      <div class="row" style="margin-top:18px"><button class="btn ok" onclick="fecharComanda(${c._id}, ${c.total})">Fechar e receber</button><button class="btn bad" onclick="cancelarComanda(${c._id})">Cancelar comanda</button></div>`
    : `${(c.pagamentos || []).length ? `<h2 style="margin-top:16px">Pagamentos</h2><table>${c.pagamentos.map((p) => `<tr><td>${esc(p.forma.descricao)}</td><td>${dt(p.data_pagamento)}</td><td class="n">${brl(p.valor)}</td></tr>`).join("")}</table>` : ""}
       ${c.avaliacao ? `<h2 style="margin-top:16px">Avaliação</h2><p>Comida ${"★".repeat(c.avaliacao.nota_comida)} · Atendimento ${"★".repeat(c.avaliacao.nota_atendimento)}<br><i>${esc(c.avaliacao.comentario || "")}</i></p>` : ""}`}`;
}
async function verDoc(id) { const c = await api("/api/colecoes/comandas?q=" + id); const d = c.docs.find((x) => x._id === id);
  abrirModal(`<h2>Documento da comanda #${id}</h2><p class="sub">É assim que a comanda fica gravada: itens, pagamentos, avaliação e entrega ficam <b>dentro</b> do mesmo documento.</p><pre>${esc(JSON.stringify(d, null, 2))}</pre>`); }
function baixasHtml(b) { return b.length ? "<br><small>Baixa de estoque: " + b.map((x) => `${esc(x.nome)} −${n3(x.q)}`).join(", ") + "</small>" : ""; }
async function lancarItem(id) {
  try { const r = await api(`/api/comandas/${id}/itens`, { method: "POST", body: { id_produto: $("#itProd").value, quantidade: $("#itQtd").value, observacao: $("#itObs").value } });
    toast(`✔ ${esc(r.item.produto)} lançado na comanda #${id}${baixasHtml(r.baixas)}`, "ok"); vComandas(); } catch (e) { erro(e); }
}
async function novaComanda() {
  const a = await aux(true);
  const livres = a.mesas.filter((m) => !a.ocupadas.includes(m._id));
  abrirModal(`<h2>Nova comanda</h2><div class="row"><div><label>Tipo</label><select id="ncTipo" onchange="$('#ncMesaBox').style.display=this.value==='Salão'?'':'none'"><option>Salão</option><option>Retirada</option><option>Delivery</option></select></div>
    <div id="ncMesaBox"><label>Mesa (livres)</label><select id="ncMesa">${opts(livres, "_id", (m) => `Mesa ${m.numero} · ${m.area.nome} · ${m.capacidade} lugares`)}</select></div></div>
    <div class="row"><div><label>Atendente</label><select id="ncAt">${opts(a.funcionarios, "_id", (f) => `${f.nome} (${f.cargo.nome})`)}</select></div>
    <div><label>Cliente (opcional)</label><select id="ncCli"><option value="">—</option>${opts(a.clientes, "_id", "nome")}</select></div>
    <div style="flex:.5"><label>Pessoas</label><input id="ncPes" type="number" min="1" value="2"></div></div>
    <div class="row"><div style="flex:3"><label>Primeiro item</label><select id="ncProd">${opts(a.produtos, "_id", (p) => `${p.categoria.nome} · ${p.nome} — ${brl(p.preco_venda)}`)}</select></div>
    <div><label>Qtd</label><input id="ncQtd" type="number" min="1" value="1"></div></div>
    <p class="sub" style="margin-top:12px">Comandas de salão exigem mesa (RN13) e recebem taxa de serviço de 10%. Depois de aberta, tente lançar o mesmo produto duas vezes para ver a RN17 recusar.</p>
    <button class="btn" style="margin-top:6px" onclick="criarComanda()">Abrir comanda</button>`);
}
async function criarComanda() {
  const tipo = $("#ncTipo").value;
  try { const r = await api("/api/comandas", { method: "POST", body: { tipo, mesa_id: tipo === "Salão" ? $("#ncMesa").value : null,
      atendente_id: $("#ncAt").value, id_cliente: $("#ncCli").value, qtd_pessoas: tipo === "Salão" ? $("#ncPes").value : null,
      id_produto: $("#ncProd").value, quantidade: $("#ncQtd").value } });
    fecharModal(); comandaSel = r.comanda._id; toast(`✔ Comanda #${r.comanda._id} aberta${baixasHtml(r.baixas)}`, "ok"); vComandas(); } catch (e) { erro(e); }
}
async function fecharComanda(id, total) {
  const a = await aux();
  abrirModal(`<h2>Fechar comanda #${id} · total ${brl(total)}</h2><div id="pgs">${linhaPg(a, total)}</div>
    <button class="btn sec sm" style="margin-top:8px" onclick="$('#pgs').insertAdjacentHTML('beforeend', linhaPg(AUX, 0))">+ dividir pagamento</button>
    <h2 style="margin-top:18px">Avaliação do cliente (opcional)</h2><div class="row"><div><label>Comida (1 a 5)</label><input id="avC" type="number" min="1" max="5"></div>
    <div><label>Atendimento (1 a 5)</label><input id="avA" type="number" min="1" max="5"></div></div><label>Comentário</label><input id="avT">
    <button class="btn ok" style="margin-top:16px" onclick="confirmarFechamento(${id})">Confirmar pagamento</button>`);
}
const linhaPg = (a, v) => `<div class="row pg"><div><label>Forma</label><select>${opts(a.formas, "_id", (f) => `${f.descricao} (taxa ${f.taxa_operadora}%)`)}</select></div><div><label>Valor</label><input type="number" step="0.01" value="${v ? v.toFixed(2) : ""}"></div></div>`;
async function confirmarFechamento(id) {
  const pagamentos = [...document.querySelectorAll(".pg")].map((l) => ({ forma_id: $("select", l).value, valor: $("input", l).value }));
  try { await api(`/api/comandas/${id}/fechar`, { method: "POST", body: { pagamentos,
      avaliacao: $("#avC").value ? { nota_comida: $("#avC").value, nota_atendimento: $("#avA").value || $("#avC").value, comentario: $("#avT").value } : null } });
    fecharModal(); toast(`✔ Comanda #${id} fechada`, "ok"); vComandas(); } catch (e) { erro(e); }
}
async function cancelarComanda(id) {
  if (!confirm("Cancelar a comanda #" + id + "?")) return;
  try { await api(`/api/comandas/${id}/cancelar`, { method: "POST" }); toast("Comanda #" + id + " cancelada"); vComandas(); } catch (e) { erro(e); }
}

// ============================================================== CARDÁPIO
async function vCardapio() {
  const a = await aux(true);
  const porCat = {}; a.produtos.forEach((p) => (porCat[p.categoria.nome] = porCat[p.categoria.nome] || []).push(p));
  main.innerHTML = `<h1>Cardápio</h1><p class="sub">Cada produto guarda sua categoria, sua ficha técnica e seu histórico de preços dentro do próprio documento.</p>
  <div class="grid g32"><div class="card"><div class="scroll" style="max-height:640px"><table><thead><tr><th>Produto</th><th>Ficha técnica</th><th class="n">Preço</th><th></th></tr></thead><tbody>
  ${Object.entries(porCat).map(([cat, ps]) => `<tr><td colspan="4" style="background:#fbf6ef"><b>${esc(cat)}</b></td></tr>` + ps.map((p) => `<tr><td>${esc(p.nome)}<div class="sub" style="margin:0">${p.tempo_preparo_min ? p.tempo_preparo_min + " min" : ""}${p.historico_precos.length ? ` · ${p.historico_precos.length} alteraç${p.historico_precos.length > 1 ? "ões" : "ão"} de preço` : ""}</div></td>
    <td style="font-size:12px;color:var(--mut)">${p.ficha_tecnica.map((f) => `${esc(f.insumo)} ${n3(f.quantidade)} ${f.unidade}`).join("<br>") || "—"}</td><td class="n">${brl(p.preco_venda)}</td>
    <td><button class="btn sec sm" onclick="alterarPreco(${p._id}, ${p.preco_venda})">preço</button></td></tr>`).join("")).join("")}</tbody></table></div></div>
  <div class="card"><h2>Cadastrar produto</h2><label>Nome</label><input id="pNome"><div class="row"><div><label>Categoria</label><select id="pCat">${opts(a.categorias, "_id", "nome")}</select></div>
    <div><label>Preço (R$)</label><input id="pPreco" type="number" step="0.01"></div><div><label>Preparo (min)</label><input id="pTempo" type="number"></div></div>
    <label>Ficha técnica (insumo e quantidade por porção)</label><div id="fichas">${linhaFicha(a)}</div>
    <button class="btn sec sm" style="margin-top:6px" onclick="$('#fichas').insertAdjacentHTML('beforeend', linhaFicha(AUX))">+ insumo</button>
    <div style="margin-top:14px"><button class="btn" onclick="salvarProduto()">Salvar produto</button></div>
    <p class="sub" style="margin-top:12px">Teste: salve com preço 0 e veja a validação <code>minimum: 0.01</code> do MongoDB recusar.</p></div></div>`;
}
const linhaFicha = (a) => `<div class="row fi" style="margin-top:6px"><div style="flex:3"><select><option value="">—</option>${opts(a.insumos, "_id", (i) => `${i.nome} (${i.unidade.sigla})`)}</select></div><div><input type="number" step="0.001" placeholder="qtd"></div></div>`;
async function salvarProduto() {
  const ficha = [...document.querySelectorAll(".fi")].map((l) => ({ id_insumo: $("select", l).value, quantidade: $("input", l).value }));
  try { const p = await api("/api/produtos", { method: "POST", body: { nome: $("#pNome").value, categoria_id: $("#pCat").value, preco: $("#pPreco").value, tempo: $("#pTempo").value, ficha } });
    toast(`✔ Produto "${esc(p.nome)}" cadastrado com _id ${p._id}`, "ok"); vCardapio(); } catch (e) { erro(e); }
}
async function alterarPreco(id, atual) {
  const v = prompt("Novo preço (atual " + brl(atual) + "):", atual); if (!v) return;
  try { const p = await api(`/api/produtos/${id}/preco`, { method: "PATCH", body: { preco: v.replace(",", ".") } });
    abrirModal(`<h2>Preço alterado</h2><p>O valor anterior foi guardado no vetor <code>historico_precos</code> do próprio produto:</p><pre>${esc(JSON.stringify(p.historico_precos, null, 2))}</pre>`); vCardapio(); } catch (e) { erro(e); }
}

// ============================================================== CLIENTES
async function vClientes() {
  const [a, l] = await Promise.all([aux(true), api("/api/colecoes/clientes?limit=100")]);
  main.innerHTML = `<h1>Clientes</h1><p class="sub">Os endereços ficam embutidos no documento do cliente.</p>
  <div class="grid g32"><div class="card"><div class="scroll" style="max-height:640px"><table><thead><tr><th>_id</th><th>Nome</th><th>Telefone</th><th>Cidade</th><th class="n">Endereços</th></tr></thead><tbody>
  ${l.docs.map((c) => `<tr class="click" onclick='abrirModal("<h2>${esc(c.nome)}</h2><pre>"+esc(JSON.stringify(${JSON.stringify(c)},null,2))+"</pre>")'><td>${c._id}</td><td>${esc(c.nome)}<div class="sub" style="margin:0">${esc(c.email || "")}</div></td><td>${c.telefone}</td><td>${esc(c.cidade ? c.cidade.nome + "/" + c.cidade.uf : "")}</td><td class="n">${(c.enderecos || []).length}</td></tr>`).join("")}</tbody></table></div></div>
  <div class="card"><h2>Cadastrar cliente</h2><label>Nome</label><input id="cNome"><div class="row"><div><label>Telefone (só números)</label><input id="cTel" placeholder="12991234567"></div><div><label>Cidade</label><select id="cCid">${opts(a.cidades, "_id", (c) => c.nome + "/" + c.uf)}</select></div></div>
    <label>E-mail</label><input id="cEmail"><h2 style="margin-top:16px">Endereço (opcional)</h2>
    <div class="row"><div style="flex:3"><label>Logradouro</label><input id="cLog"></div><div><label>Número</label><input id="cNum"></div></div>
    <div class="row"><div><label>Bairro</label><input id="cBai"></div><div><label>CEP</label><input id="cCep"></div></div>
    <div style="margin-top:14px"><button class="btn" onclick="salvarCliente()">Salvar cliente</button></div>
    <p class="sub" style="margin-top:12px">Teste: use um telefone com letras ou um telefone já cadastrado para ver o MongoDB recusar.</p></div></div>`;
}
async function salvarCliente() {
  try { const c = await api("/api/clientes", { method: "POST", body: { nome: $("#cNome").value, telefone: $("#cTel").value, cidade_id: $("#cCid").value, email: $("#cEmail").value,
      logradouro: $("#cLog").value, numero: $("#cNum").value, bairro: $("#cBai").value, cep: $("#cCep").value } });
    toast(`✔ Cliente "${esc(c.nome)}" cadastrado com _id ${c._id}`, "ok"); vClientes(); } catch (e) { erro(e); }
}

// ============================================================== ESTOQUE
async function vEstoque() {
  const r = await api("/api/estoque");
  main.innerHTML = `<h1>Estoque</h1><p class="sub">Os insumos baixam automaticamente quando um item é lançado em uma comanda, conforme a ficha técnica do produto.</p>
  <div class="grid g32"><div class="card"><div class="scroll" style="max-height:640px"><table><thead><tr><th>Insumo</th><th class="n">Atual</th><th class="n">Mínimo</th><th>Nível</th><th>Fornecedor</th></tr></thead><tbody>
  ${r.insumos.map((i) => { const p = Math.min(100, (i.estoque_atual / (i.estoque_minimo * 2 || 1)) * 100);
    return `<tr><td>${esc(i.nome)} ${i.baixo ? '<span class="tag bad">repor</span>' : ""}</td><td class="n">${n3(i.estoque_atual)} ${i.unidade.sigla}</td><td class="n">${n3(i.estoque_minimo)}</td>
    <td><div class="bar"><i class="${i.baixo ? "low" : ""}" style="width:${p}%"></i></div></td><td style="font-size:12px">${esc(i.fornecedor || "")}</td></tr>`; }).join("")}</tbody></table></div></div>
  <div class="card"><h2>Últimas movimentações</h2><table>${r.movs.map((m) => `<tr><td>${dt(m.data_movimentacao)}<div class="sub" style="margin:0">${esc(m.origem || "")}</div></td><td>${esc(m.insumo)}</td>
    <td><span class="tag ${m.tipo === "Entrada" ? "ok" : m.tipo === "Saída" ? "bad" : ""}">${m.tipo}</span></td><td class="n">${n3(m.quantidade)} ${m.unidade}</td></tr>`).join("")}</table></div></div>`;
}

// ============================================================== EXPLORADOR DE COLEÇÕES
let colSel = "comandas", colSkip = 0;
async function vColecoes(nome) {
  if (nome) { colSel = nome; colSkip = 0; }
  const res = await api("/api/resumo");
  main.innerHTML = `<h1>Coleções</h1><p class="sub">Navegue pelos documentos, pela regra de validação e pelos índices de cada coleção.</p>
  <div class="row" style="margin-bottom:14px"><div><select id="colNome" onchange="colSkip=0;vColecoes(this.value)">${res.colecoes.map((c) => `<option ${c.nome === colSel ? "selected" : ""}>${c.nome}</option>`).join("")}</select></div>
  <div style="flex:2"><input id="colQ" placeholder="buscar por nome, descrição, status ou _id…" onkeydown="if(event.key==='Enter'){colSkip=0;carregarCol()}"></div><div style="flex:0"><button class="btn" onclick="colSkip=0;carregarCol()">Buscar</button></div></div>
  <div id="colOut"></div>`;
  carregarCol();
}
async function carregarCol() {
  const q = $("#colQ") ? $("#colQ").value : "";
  const r = await api(`/api/colecoes/${colSel}?limit=25&skip=${colSkip}&q=${encodeURIComponent(q)}`);
  window._docs = r.docs;
  $("#colOut").innerHTML = `<div class="card"><div class="meta">${r.total} documento(s) · mostrando ${r.total ? colSkip + 1 : 0}–${colSkip + r.docs.length}
    <button class="btn sec sm" ${colSkip ? "" : "disabled"} onclick="colSkip-=25;carregarCol()">‹</button><button class="btn sec sm" ${colSkip + 25 < r.total ? "" : "disabled"} onclick="colSkip+=25;carregarCol()">›</button> · clique numa linha para ver o documento</div>
    ${tabela(r.docs)}</div>
    <div class="grid g2" style="margin-top:16px"><div class="card"><h2>Regra de validação ($jsonSchema)</h2><pre style="max-height:300px">${esc(JSON.stringify(r.validador, null, 2))}</pre></div>
    <div class="card"><h2>Índices</h2><table>${r.indices.map((i) => `<tr><td><b>${esc(i.name)}</b></td><td><code>${esc(JSON.stringify(i.key))}</code></td><td>${i.unique ? '<span class="tag ok">único</span>' : ""}${i.partialFilterExpression ? ' <span class="tag">parcial</span>' : ""}</td></tr>`).join("")}</table></div></div>`;
  document.querySelectorAll("#colOut tbody tr").forEach((tr, i) => { tr.classList.add("click"); tr.onclick = () => abrirModal(`<h2>${colSel} · _id ${esc(window._docs[i]._id)}</h2><pre>${esc(JSON.stringify(window._docs[i], null, 2))}</pre>`); });
}

// ============================================================== 30 CONSULTAS
let CONS = null, consSel = 1;
async function vConsultas() {
  CONS = CONS || await api("/api/consultas");
  main.innerHTML = `<h1>As 30 consultas do relatório</h1><p class="sub">Cada consulta é executada no <span class="mongo">mongosh</span>, exatamente como está no relatório, e o resultado vem direto do banco.</p>
  <div class="grid" style="grid-template-columns:320px 1fr"><div class="card qlist">${CONS.map((c) => `<div class="q ${c.n === consSel ? "on" : ""}" onclick="verConsulta(${c.n})"><b>${c.n}</b><span>${esc(c.titulo)}</span></div>`).join("")}</div>
  <div class="card" id="cOut"></div></div>`;
  verConsulta(consSel);
}
function verConsulta(n) {
  consSel = n; const c = CONS.find((x) => x.n === n);
  document.querySelectorAll(".q").forEach((e, i) => e.classList.toggle("on", i + 1 === n));
  $("#cOut").innerHTML = `<h2>Consulta ${n} · ${esc(c.titulo)}</h2><p>${esc(c.descricao)}</p>${c.recursos ? `<div class="meta">Recursos: ${esc(c.recursos)}</div>` : ""}
    <pre>${esc(c.codigo)}</pre><div class="meta"><button class="btn" id="btnRun" onclick="rodarConsulta(${n})">▶ Executar no MongoDB</button><span id="cMs"></span></div><div id="cRes"></div>`;
}
async function rodarConsulta(n) {
  $("#btnRun").disabled = true; $("#cRes").innerHTML = '<div class="empty">executando…</div>';
  const r = await api("/api/consultas/" + n, { method: "POST" }).catch((e) => e);
  $("#btnRun").disabled = false;
  if (r.erro) { $("#cRes").innerHTML = `<div class="rej"><pre class="light">${esc(r.erro)}</pre></div>`; return; }
  const rows = Array.isArray(r.resultado) ? r.resultado : [r.resultado];
  $("#cMs").textContent = `${rows.length} documento(s) · ${r.ms} ms`;
  $("#cRes").innerHTML = tabela(rows) + `<details style="margin-top:10px"><summary>ver JSON</summary><pre>${esc(JSON.stringify(r.resultado, null, 2))}</pre></details>`;
}

// ============================================================== VALIDAÇÃO
async function vValidacao() {
  const t = await api("/api/validacao");
  main.innerHTML = `<h1>Regras de integridade</h1><p class="sub">Cada botão tenta gravar um dado inválido diretamente no MongoDB. O próprio banco recusa a operação, com base no <code>$jsonSchema</code>, nas expressões <code>$expr</code> e nos índices únicos.</p>
  <div class="grid g2"><div class="card">${t.map((x) => `<div class="row" style="align-items:center;margin-bottom:8px"><div>${esc(x.titulo)}</div><div style="flex:0"><button class="btn sm" onclick="testar('${x.id}', this)">Tentar gravar</button></div></div>`).join("")}
  <button class="btn sec" style="margin-top:8px" onclick="testarTodos()">Executar todos</button></div><div class="card" id="vOut"><div class="empty">O resultado aparece aqui.</div></div></div>`;
}
async function testar(id, btn) {
  const r = await api("/api/validacao/" + id, { method: "POST" });
  const titulo = btn ? btn.closest(".row").firstElementChild.textContent : id;
  const html = r.aceito ? `<div class="acc"><b>${esc(titulo)}</b><br>${esc(r.aviso)}</div>`
    : `<div class="rej"><b>❌ ${esc(titulo)}</b><br>Rejeitado pelo MongoDB · código <b>${r.codigo}</b> (${esc(r.nome)})</div>${r.detalhes ? `<details><summary>detalhes do erro</summary><pre>${esc(JSON.stringify(r.detalhes, null, 2))}</pre></details>` : ""}`;
  if (btn) $("#vOut").innerHTML = html; return html;
}
async function testarTodos() {
  const btns = [...document.querySelectorAll("#main .card .row button")]; let html = "";
  for (const b of btns) html += await testar(b.getAttribute("onclick").match(/'(.+?)'/)[1], null).then((h) => h.replace(/<b>❌ [^<]*<\/b>/, "<b>❌ " + esc(b.closest(".row").firstElementChild.textContent) + "</b>"));
  $("#vOut").innerHTML = html;
}

// ============================================================== CONSOLE
const EXEMPLOS = [
  'db.comandas.find({ status: "Aberta" }, { itens: 1, mesa: 1 })',
  'db.produtos.find({ "categoria.nome": "Sobremesas" }, { nome: 1, preco_venda: 1 })',
  'db.comandas.aggregate([\n  { $unwind: "$pagamentos" },\n  { $group: { _id: "$pagamentos.forma.descricao", total: { $sum: "$pagamentos.valor" } } },\n  { $sort: { total: -1 } }\n])',
  'db.insumos.find({ $expr: { $lt: ["$estoque_atual", "$estoque_minimo"] } }, { nome: 1, estoque_atual: 1, estoque_minimo: 1 })',
  'db.comandas.countDocuments({ tipo: "Delivery" })'];
function vConsole() {
  main.innerHTML = `<h1>Console MongoDB</h1><p class="sub">Digite qualquer comando do <span class="mongo">mongosh</span> e execute no banco <b>restaurante</b>. Ótimo para responder perguntas do professor na hora.</p>
  <div class="card"><div class="chips" style="margin-bottom:10px">${EXEMPLOS.map((e, i) => `<span class="tag" style="cursor:pointer" onclick="$('#cons').value=EXEMPLOS[${i}]">exemplo ${i + 1}</span>`).join("")}</div>
  <textarea id="cons" rows="7" spellcheck="false" onkeydown="if(event.ctrlKey&&event.key==='Enter')rodarConsole()">${esc(EXEMPLOS[0])}</textarea>
  <div class="meta"><button class="btn" id="btnCons" onclick="rodarConsole()">▶ Executar (Ctrl+Enter)</button><span id="consMs"></span></div><div id="consOut"></div></div>`;
}
async function rodarConsole() {
  $("#btnCons").disabled = true;
  const r = await api("/api/console", { method: "POST", body: { code: $("#cons").value } }).catch((e) => e);
  $("#btnCons").disabled = false;
  if (r.erro) { $("#consOut").innerHTML = `<div class="rej"><pre class="light">${esc(r.erro)}</pre></div>`; $("#consMs").textContent = ""; return; }
  const v = r.resultado, rows = Array.isArray(v) ? v : [v];
  $("#consMs").textContent = `${Array.isArray(v) ? v.length + " documento(s) · " : ""}${r.ms} ms`;
  $("#consOut").innerHTML = (rows.length && typeof rows[0] === "object" && rows[0] !== null ? tabela(rows) : "") + `<pre style="margin-top:10px">${esc(JSON.stringify(v, null, 2))}</pre>`;
}

// ============================================================== navegação
const VIEWS = { painel: vPainel, comandas: vComandas, cardapio: vCardapio, clientes: vClientes, estoque: vEstoque,
  colecoes: vColecoes, consultas: vConsultas, validacao: vValidacao, console: vConsole };
function ir(v, arg) {
  document.querySelectorAll("#nav a").forEach((a) => a.classList.toggle("on", a.dataset.v === v));
  if (location.hash !== "#" + v) history.replaceState(null, "", "#" + v);
  fecharModal();
  Promise.resolve(VIEWS[v](arg)).catch((e) => { main.innerHTML = `<div class="rej">Erro ao carregar: ${esc(e.erro || e.message || e)}</div>`; });
}
document.querySelectorAll("#nav a").forEach((a) => (a.onclick = () => ir(a.dataset.v)));
window.addEventListener("hashchange", () => { const v = location.hash.slice(1); if (v in VIEWS) ir(v); });
$("#modal").onclick = (e) => { if (e.target.id === "modal") fecharModal(); };
api("/api/resumo").then((r) => ($("#dbinfo").innerHTML = `<b>●</b> MongoDB ${r.versao}<br>banco: ${r.banco}`)).catch(() => ($("#dbinfo").textContent = "sem conexão"));
ir((location.hash || "#painel").slice(1) in VIEWS ? location.hash.slice(1) : "painel");

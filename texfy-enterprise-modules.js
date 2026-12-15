(function () {
  'use strict';

  // ============================================================================
  // TEXFY ENTERPRISE MODULES (Têxtil & Gestão Avançada)
  // 1. Controle de Facções / Terceirizados (Lote, Grade, Prazo, 1a/2a Qualidade, Financeiro)
  // 2. Explosão de Matéria-Prima / MRP Têxtil (Consumo Tecido/Aviamentos vs Estoque)
  // 3. Régua de Cobrança (Parcelas + WhatsApp) & Comissão de Vendedores
  // 4. Importação de XML NF-e de Compra (Entrada Estoque + Conta a Pagar)
  // 5. Fechamento Mensal do Contador (ZIP XMLs + CSV Excel)
  // 6. Curva ABC (Clientes & Produtos) + Log de Auditoria
  // 7. Checklist de Onboarding ("Primeiros Passos")
  // ============================================================================

  function getERP() {
    return window.ERP || {};
  }

  function getDb() {
    const ERP = getERP();
    return typeof ERP.obterDb === 'function' ? ERP.obterDb() : ERP.db;
  }

  function saveDb() {
    const ERP = getERP();
    if (typeof ERP.salvarEstado === 'function') ERP.salvarEstado(true);
    if (typeof ERP.atualizarBadges === 'function') ERP.atualizarBadges();
  }

  function fmtMoeda(v) {
    const ERP = getERP();
    if (typeof ERP.formatarMoeda === 'function') return ERP.formatarMoeda(v);
    return (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  }

  function toast(msg, cor = 'green') {
    const ERP = getERP();
    if (typeof ERP.mostrarToast === 'function') ERP.mostrarToast(msg, cor);
    else alert(msg);
  }

  function registrarAuditoria(acao, modulo, detalhe) {
    const db = getDb();
    if (!db) return;
    if (!Array.isArray(db.auditLogs)) db.auditLogs = [];
    let usuario = 'Sistema';
    let perfil = 'Admin';
    try {
      const u = window.ERP_CLOUD?.obterUsuarioLogado?.();
      const p = window.ERP_CLOUD?.obterPerfilAtivo?.();
      if (u) usuario = u.user_metadata?.full_name || u.email || 'Usuário';
      else if (window.location.pathname.includes('demo')) usuario = 'Showroom Demo';
      if (p) perfil = p.nome || p.cargo || 'Admin';
    } catch (_) {}

    db.auditLogs.unshift({
      id: 'aud_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
      dataIso: new Date().toISOString(),
      usuario,
      perfil,
      modulo,
      acao,
      detalhe
    });
    if (db.auditLogs.length > 300) db.auditLogs.length = 300;
  }

  function getQtdPecasPedido(p) {
    if (!p) return 1;
    const direta = Number(p.quantidadeTotal || p.grade?.total || 0);
    if (direta > 0) return direta;
    if (Array.isArray(p.itens) && p.itens.length > 0) {
      const s = p.itens.reduce((acc, it) => acc + (Number(it.grade?.total || it.quantidade || 0)), 0);
      if (s > 0) return s;
    }
    return 1;
  }

  // ============================================================================
  // 1 & 2. FACÇÕES / TERCEIRIZADOS + EXPLOSÃO DE MATÉRIA-PRIMA (MRP TÊXTIL)
  // ============================================================================
  let subAbaFaccoes = 'remessas'; // 'remessas' | 'mrp'

  function renderizarFaccoesMrp() {
    const contentArea = document.getElementById('contentArea');
    if (!contentArea) return;
    const db = getDb();
    if (!db) return;
    if (!Array.isArray(db.remessasFaccao)) db.remessasFaccao = [];
    if (!Array.isArray(db.fichaTecnicaMrp)) db.fichaTecnicaMrp = [];

    const hoje = new Date().toISOString().slice(0, 10);
    const emOficina = db.remessasFaccao.filter(r => r.status === 'Em Facção');
    const atrasadas = emOficina.filter(r => r.prazoRetorno && r.prazoRetorno < hoje);
    const concluidas = db.remessasFaccao.filter(r => r.status === 'Conferido');
    const totalPecasFora = emOficina.reduce((s, r) => s + (Number(r.qtdEnviada) || 0), 0);
    const totalPagarFaccoes = concluidas.reduce((s, r) => s + (Number(r.valorTotalAcerto) || 0), 0);

    const pedidosAtivos = (db.pedidos || []).filter(p => p.status !== 'Cancelado');
    const prestadores = (typeof getERP().obterListaPrestadoresDisponiveis === 'function')
      ? getERP().obterListaPrestadoresDisponiveis()
      : (db.prestadores || []);

    contentArea.innerHTML = `
      <div class="page-header" style="display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 12px; margin-bottom: 18px;">
        <div>
          <h1 class="page-title" style="display: flex; align-items: center; gap: 8px;">
            <span>🏭</span> Facções / Terceirizados & MRP Têxtil
          </h1>
          <p class="page-subtitle">Controle de lotes enviados para oficinas externas (1ª/2ª qualidade + Financeiro) e explosão de consumo de tecido/aviamentos.</p>
        </div>
        <div style="display: flex; gap: 8px; flex-wrap: wrap;">
          <button class="btn btn-sm ${subAbaFaccoes === 'remessas' ? 'btn-primary' : 'btn-secondary'}" id="btnSubAbaRemessas" style="font-weight: 700;">
            ✂️ Remessas & Facções (${db.remessasFaccao.length})
          </button>
          <button class="btn btn-sm ${subAbaFaccoes === 'mrp' ? 'btn-primary' : 'btn-secondary'}" id="btnSubAbaMrp" style="font-weight: 700;">
            🧵 Explosão de Matéria-Prima (MRP)
          </button>
          <button class="btn btn-primary btn-sm" id="btnNovaRemessaFaccao" style="background: #0f172a; border-color: #0f172a; font-weight: 800;">
            + Enviar Lote p/ Facção
          </button>
        </div>
      </div>

      ${subAbaFaccoes === 'remessas' ? `
        <div class="kpi-grid" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; margin-bottom: 18px;">
          <div class="kpi-card">
            <div class="kpi-label">Lotes na Rua (Em Facção)</div>
            <div class="kpi-value" style="color: #2563eb;">${emOficina.length} <span style="font-size: 12px; font-weight: 600;">(${totalPecasFora} pçs)</span></div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Facções Atrasadas</div>
            <div class="kpi-value" style="color: ${atrasadas.length > 0 ? '#dc2626' : '#16a34a'};">${atrasadas.length}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Lotes Conferidos</div>
            <div class="kpi-value" style="color: #16a34a;">${concluidas.length}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Total Acertado (Financeiro)</div>
            <div class="kpi-value text-mono" style="color: #0f172a;">${fmtMoeda(totalPagarFaccoes)}</div>
          </div>
        </div>

        <div class="card" style="padding: 0; overflow: hidden;">
          <div class="table-wrapper" style="margin: 0;">
            <table class="erp-table">
              <thead>
                <tr>
                  <th>Lote / Pedido</th>
                  <th>Facção / Oficina</th>
                  <th>Serviço & Prazo</th>
                  <th>Enviado vs Retorno</th>
                  <th>Valor Acerto</th>
                  <th style="text-align: right;">Ações</th>
                </tr>
              </thead>
              <tbody>
                ${db.remessasFaccao.length === 0 ? `
                  <tr>
                    <td colspan="6" style="text-align: center; padding: 36px; color: #64748b;">
                      Nenhuma remessa enviada para facção ainda. Clique em <strong>+ Enviar Lote p/ Facção</strong> para gerar o romaneio de saída.
                    </td>
                  </tr>
                ` : db.remessasFaccao.map(r => {
                  const atrasado = r.status === 'Em Facção' && r.prazoRetorno && r.prazoRetorno < hoje;
                  return `
                    <tr>
                      <td>
                        <strong class="text-mono">${r.codigoLote}</strong>
                        <div style="font-size: 11px; color: #64748b;">Pedido #${r.pedidoNumero} • ${r.clienteNome || ''}</div>
                      </td>
                      <td>
                        <strong>${r.faccaoNome}</strong>
                        <div style="font-size: 11px; color: #64748b;">${r.modeloNome || 'Uniforme'}</div>
                      </td>
                      <td>
                        <span style="background: #f1f5f9; padding: 2px 7px; border-radius: 4px; font-size: 11px; font-weight: 700;">${r.etapaServico}</span>
                        <div style="font-size: 11px; margin-top: 3px; color: ${atrasado ? '#dc2626' : '#64748b'}; font-weight: ${atrasado ? '800' : '500'};">
                          Prazo: ${r.prazoRetorno ? r.prazoRetorno.split('-').reverse().join('/') : '-'} ${atrasado ? '⚠️ ATRASADO' : ''}
                        </div>
                      </td>
                      <td class="text-mono" style="font-size: 12px;">
                        <div>Enviado: <strong>${r.qtdEnviada}</strong> pçs</div>
                        ${r.status === 'Conferido' ? `
                          <div style="font-size: 11px; color: #16a34a;">1ª Qual.: <strong>${r.qtd1Qualidade}</strong> • 2ª/Def.: <strong style="color:#dc2626;">${r.qtd2Qualidade || 0}</strong></div>
                        ` : `<div style="font-size: 11px; color: #d97706;">Aguardando retorno</div>`}
                      </td>
                      <td class="text-mono">
                        <strong>${fmtMoeda(r.status === 'Conferido' ? r.valorTotalAcerto : (r.qtdEnviada * r.valorPorPeca))}</strong>
                        <div style="font-size: 10.5px; color: #64748b;">${fmtMoeda(r.valorPorPeca)}/pç</div>
                      </td>
                      <td style="text-align: right; white-space: nowrap;">
                        <button type="button" class="btn btn-secondary btn-sm" onclick="window.ERP.imprimirRomaneioFaccao('${r.id}')" style="font-size: 11px; padding: 4px 8px;">🖨️ Romaneio</button>
                        ${r.status === 'Em Facção'
                          ? `<button type="button" class="btn btn-primary btn-sm" onclick="window.ERP.abrirModalConferirRetornoFaccao('${r.id}')" style="font-size: 11px; padding: 4px 8px; background: #16a34a; border-color: #16a34a;">✅ Conferir Retorno</button>`
                          : `<span style="font-size: 11px; font-weight: 800; color: #166534; background: #dcfce7; padding: 4px 8px; border-radius: 6px;">✔ Acertado</span>`
                        }
                      </td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>
      ` : renderHtmlMrpTextil(db, pedidosAtivos)}
    `;

    contentArea.querySelector('#btnSubAbaRemessas')?.addEventListener('click', () => { subAbaFaccoes = 'remessas'; renderizarFaccoesMrp(); });
    contentArea.querySelector('#btnSubAbaMrp')?.addEventListener('click', () => { subAbaFaccoes = 'mrp'; renderizarFaccoesMrp(); });
    contentArea.querySelector('#btnNovaRemessaFaccao')?.addEventListener('click', () => abrirModalNovaRemessaFaccao(prestadores, pedidosAtivos));

    if (subAbaFaccoes === 'mrp') {
      bindEventsMrpTextil(contentArea, db, pedidosAtivos);
    }
  }

  let mrpPedidoIdSel = '';
  let mrpPerdaPct = 5;

  function getSaldoEstoqueMrp(itemEst) {
    if (!itemEst) return 0;
    return Number(itemEst.saldoAtual ?? itemEst.quantidade ?? itemEst.saldo ?? 0) || 0;
  }

  function obterCompraMrpDoPedido(db, p) {
    if (!db || !p || !Array.isArray(db.compras)) return null;
    return db.compras.find(c => {
      if (!c) return false;
      const st = String(c.status || '').toLowerCase();
      if (st === 'cancelado' || st === 'cancelada') return false;
      if (p.mrpCompraGeradaId && c.id === p.mrpCompraGeradaId) return true;
      return c.origem === 'MRP Têxtil' && (
        (c.pedidoId && c.pedidoId === p.id) ||
        (c.pedidoNumero != null && p.numero != null && String(c.pedidoNumero) === String(p.numero))
      );
    }) || null;
  }

  function calcularExplosaoMrpPedido(db, p, perdaPct) {
    const qtdPecasTotal = getQtdPecasPedido(p);
    const fatorPerda = 1 + ((Number(perdaPct) || 0) / 100);
    const estoqueArr = Array.isArray(db?.estoque) ? db.estoque : (Array.isArray(db?.insumos) ? db.insumos : []);
    const mapaLinhas = new Map();

    const adicionarLinha = (chave, dados) => {
      if (!mapaLinhas.has(chave)) {
        mapaLinhas.set(chave, {
          ...dados,
          necBruta: Number((Number(dados.necBruta) || 0).toFixed(2)),
          saldoAtual: Number((Number(dados.saldoAtual) || 0).toFixed(2)),
          consumidoNaBaixa: Number((Number(dados.consumidoNaBaixa) || 0).toFixed(2)),
          falta: Number((Number(dados.falta) || 0).toFixed(2)),
          _temFaltaBaixaRegistrada: !!dados._temFaltaBaixaRegistrada
        });
        return;
      }
      const atual = mapaLinhas.get(chave);
      atual.necBruta = Number((atual.necBruta + (Number(dados.necBruta) || 0)).toFixed(2));
      atual.consumidoNaBaixa = Number((atual.consumidoNaBaixa + (Number(dados.consumidoNaBaixa) || 0)).toFixed(2));
      if (dados._temFaltaBaixaRegistrada || atual._temFaltaBaixaRegistrada) {
        atual._temFaltaBaixaRegistrada = true;
        atual.falta = Number((atual.falta + (Number(dados.falta) || 0)).toFixed(2));
      } else {
        atual.falta = Math.max(0, Number((atual.necBruta - atual.saldoAtual).toFixed(2)));
      }
    };

    const isItemVestuario = (it) => !!(it && (it.isVestuarioPronto || it.modoOrigemMaterial === 'vestuario_pronto'));
    const isItemTecidoEst = (it) => !isItemVestuario(it) && !!(it && (it.utilizarEstoque || it.modoOrigemMaterial === 'tecido_estoque'));
    const isEstVestuario = (e) => !!(e && (e.categoria === 'Vestuário Pronto' || e.tipo === 'vestuario_pronto'));

    if (p && Array.isArray(p.itens) && p.itens.length > 0) {
      p.itens.forEach((it, idx) => {
        const qtdIt = Number(it.grade?.total || it.quantidade || 0) || 0;

        if (isItemVestuario(it)) {
          const matchEst = estoqueArr.find(e =>
            (it.estoqueItemId && e.id === it.estoqueItemId) ||
            (it.estoqueItemDesc && String(e.descricao || e.nome || '').toLowerCase() === String(it.estoqueItemDesc).toLowerCase())
          );
          const desc = matchEst?.descricao || matchEst?.nome || it.estoqueItemDesc || it.produtoNome || `Peça Pronta #${idx + 1}`;
          const saldoAtual = getSaldoEstoqueMrp(matchEst);
          const necBruta = qtdIt;
          const temBaixaReg = !!(p.estoqueJaDeduzido && it.estoqueFaltaNaBaixa != null);
          const falta = temBaixaReg ? Math.max(0, Number(it.estoqueFaltaNaBaixa)) : Math.max(0, necBruta - saldoAtual);
          const consumidoNaBaixa = temBaixaReg ? (Number(it.estoqueConsumidoNaBaixa) || 0) : 0;
          const custoUnit = Number(matchEst?.custoMedioUnitario || it.custoUnitarioEstoque || 0);
          const chave = `vest:${matchEst?.id || it.estoqueItemId || desc.toLowerCase()}`;

          adicionarLinha(chave, {
            nome: `${desc} (Peça Pronta)`,
            tipo: 'Vestuário Pronto',
            origemTag: 'Peça Pronta do Estoque',
            estoqueItemId: matchEst?.id || it.estoqueItemId || '',
            consumoUnit: 1,
            un: 'UN',
            necBruta,
            saldoAtual,
            consumidoNaBaixa,
            falta,
            custoUnitario: custoUnit,
            _temFaltaBaixaRegistrada: temBaixaReg
          });
          return;
        }

        if (isItemTecidoEst(it)) {
          const matchEst = estoqueArr.find(e =>
            (it.estoqueItemId && e.id === it.estoqueItemId) ||
            (!isEstVestuario(e) && it.estoqueItemDesc && String(e.descricao || e.nome || '').toLowerCase() === String(it.estoqueItemDesc).toLowerCase())
          );
          const unRaw = String(matchEst?.unidade || it.unidadeTecido || 'kg').toLowerCase();
          const un = (unRaw === 'metro' || unRaw === 'metros' || unRaw === 'm') ? 'M' : (unRaw === 'un' ? 'UN' : 'KG');
          const consPadrao = (un === 'M') ? 0.75 : 0.28;
          const necBruta = Number(it.consumoTotalTecido) > 0
            ? Number(Number(it.consumoTotalTecido).toFixed(2))
            : Number((qtdIt * (Number(it.consumoTecido) || consPadrao) * fatorPerda).toFixed(2));
          const consumoUnit = qtdIt > 0 ? Number((necBruta / qtdIt).toFixed(3)) : Number((Number(it.consumoTecido) || consPadrao).toFixed(3));
          const saldoAtual = getSaldoEstoqueMrp(matchEst);
          const temBaixaReg = !!(p.estoqueJaDeduzido && it.estoqueFaltaNaBaixa != null);
          const falta = temBaixaReg
            ? Math.max(0, Number(Number(it.estoqueFaltaNaBaixa).toFixed(2)))
            : Math.max(0, Number((necBruta - saldoAtual).toFixed(2)));
          const consumidoNaBaixa = temBaixaReg ? (Number(it.estoqueConsumidoNaBaixa) || 0) : 0;
          const desc = matchEst?.descricao || matchEst?.nome || it.estoqueItemDesc || `Malha / Tecido (${it.corTecido || it.produtoNome || 'Estoque'})`;
          const custoUnit = Number(matchEst?.custoMedioUnitario || it.custoTecidoKg || 0);
          const chave = `tec:${matchEst?.id || it.estoqueItemId || desc.toLowerCase()}`;

          adicionarLinha(chave, {
            nome: desc,
            tipo: 'Tecido',
            origemTag: 'Tecido do Estoque',
            estoqueItemId: matchEst?.id || it.estoqueItemId || '',
            consumoUnit,
            un,
            necBruta,
            saldoAtual,
            consumidoNaBaixa,
            falta,
            custoUnitario: custoUnit,
            _temFaltaBaixaRegistrada: temBaixaReg
          });
        }
      });
    } else if (p) {
      // Pedido legado sem p.itens: considera apenas se estiver explicitamente vinculado ao estoque
      if (p.isVestuarioPronto || p.modoOrigemMaterial === 'vestuario_pronto') {
        const matchEst = estoqueArr.find(e => p.estoqueItemId && e.id === p.estoqueItemId);
        const saldoAtual = getSaldoEstoqueMrp(matchEst);
        const falta = Math.max(0, qtdPecasTotal - saldoAtual);
        adicionarLinha('legado:vest', {
          nome: `${matchEst?.descricao || p.produtoNome || 'Peça Pronta'} (Peça Pronta)`,
          tipo: 'Vestuário Pronto',
          origemTag: 'Peça Pronta do Estoque',
          estoqueItemId: matchEst?.id || p.estoqueItemId || '',
          consumoUnit: 1,
          un: 'UN',
          necBruta: qtdPecasTotal,
          saldoAtual,
          consumidoNaBaixa: 0,
          falta,
          custoUnitario: Number(matchEst?.custoMedioUnitario || 0)
        });
      } else if (p.utilizarEstoque || p.modoOrigemMaterial === 'tecido_estoque') {
        const matchEst = estoqueArr.find(e =>
          (p.estoqueItemId && e.id === p.estoqueItemId) ||
          (!isEstVestuario(e) && (String(e.descricao || e.nome || '').toLowerCase().includes('malha') || String(e.descricao || e.nome || '').toLowerCase().includes('tecido')))
        );
        const unRaw = String(matchEst?.unidade || p.unidadeTecido || 'kg').toLowerCase();
        const un = (unRaw === 'metro' || unRaw === 'metros' || unRaw === 'm') ? 'M' : (unRaw === 'un' ? 'UN' : 'KG');
        const consPadrao = (un === 'M') ? 0.75 : 0.28;
        const saldoAtual = getSaldoEstoqueMrp(matchEst);
        const necBruta = Number((qtdPecasTotal * consPadrao * fatorPerda).toFixed(2));
        adicionarLinha('legado:tec', {
          nome: matchEst?.descricao || 'Malha / Tecido Principal (kg)',
          tipo: 'Tecido',
          origemTag: 'Tecido do Estoque',
          estoqueItemId: matchEst?.id || p.estoqueItemId || '',
          consumoUnit: consPadrao,
          un,
          necBruta,
          saldoAtual,
          consumidoNaBaixa: 0,
          falta: Math.max(0, Number((necBruta - saldoAtual).toFixed(2))),
          custoUnitario: Number(matchEst?.custoMedioUnitario || 0)
        });
      }
    }

    const linhas = Array.from(mapaLinhas.values());
    const faltantes = linhas.filter(l => l.falta > 0);
    return { qtdPecas: qtdPecasTotal, linhas, faltantes };
  }

  function renderHtmlMrpTextil(db, pedidosAtivos) {
    if (!mrpPedidoIdSel && pedidosAtivos.length > 0) mrpPedidoIdSel = pedidosAtivos[0].id;
    const p = pedidosAtivos.find(x => x.id === mrpPedidoIdSel) || pedidosAtivos[0];
    if (p) mrpPedidoIdSel = p.id;

    const { qtdPecas, linhas, faltantes } = calcularExplosaoMrpPedido(db, p, mrpPerdaPct);
    const compraExistente = p ? obterCompraMrpDoPedido(db, p) : null;
    const codigoExistente = compraExistente ? (compraExistente.codigo || compraExistente.id) : '';

    const btnAttrDisabled = (compraExistente || faltantes.length === 0) ? 'disabled' : '';
    const btnBg = compraExistente ? '#dcfce7' : (faltantes.length > 0 ? '#dc2626' : '#94a3b8');
    const btnColor = compraExistente ? '#166534' : '#ffffff';
    const btnBorder = compraExistente ? '#86efac' : btnBg;
    const btnTexto = compraExistente
      ? `✅ Ordem de Compra Gerada (#${codigoExistente})`
      : (faltantes.length > 0
        ? `🛒 Gerar Compra dos Faltantes (${faltantes.length})`
        : '✅ Sem Faltantes para Comprar');

    return `
      <div class="card" style="padding: 16px; margin-bottom: 16px;">
        <div style="display: grid; grid-template-columns: 2fr 0.8fr 1.35fr; gap: 12px; align-items: end;">
          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label">Selecionar Pedido para Explosão de Matéria-Prima (MRP)</label>
            <select id="mrpSelectPedido" class="form-select font-bold">
              ${pedidosAtivos.length === 0 ? '<option value="">Nenhum pedido ativo</option>' : pedidosAtivos.map(ped => {
                const compraPed = obterCompraMrpDoPedido(db, ped);
                const { faltantes: faltPed } = calcularExplosaoMrpPedido(db, ped, mrpPerdaPct);
                const sufixo = compraPed
                  ? ` — [OC Gerada #${compraPed.codigo || compraPed.id}]`
                  : (faltPed.length > 0 ? ` — [⚠️ Faltam ${faltPed.length} item(ns)]` : '');
                return `<option value="${ped.id}" ${p?.id === ped.id ? 'selected' : ''}>Pedido #${ped.numero} — ${ped.clienteNome} (${getQtdPecasPedido(ped)} peças)${sufixo}</option>`;
              }).join('')}
            </select>
          </div>
          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label">% Quebra / Perda Corte</label>
            <input type="number" id="mrpInputPerda" class="form-input text-mono" min="0" max="30" step="1" value="${mrpPerdaPct}">
          </div>
          <div>
            <button type="button" class="btn btn-primary btn-sm" id="btnGerarCompraMrp" ${btnAttrDisabled} style="width: 100%; font-weight: 800; background: ${btnBg}; color: ${btnColor}; border-color: ${btnBorder}; ${compraExistente ? 'cursor: not-allowed; opacity: 0.95;' : ''}">
              ${btnTexto}
            </button>
          </div>
        </div>
        ${compraExistente ? `
          <div style="margin-top: 10px; padding: 8px 12px; background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 6px; font-size: 11.5px; color: #166534;">
            🔒 <strong>Trava contra duplicidade ativa:</strong> A ordem de compra <strong>#${codigoExistente}</strong> já foi gerada para o Pedido #${p.numero} em ${compraExistente.data || 'hoje'} (${compraExistente.status || 'Pendente'}).
          </div>
        ` : ''}
      </div>

      <div class="card" style="padding: 0; overflow: hidden;">
        <div class="table-wrapper" style="margin: 0;">
          <table class="erp-table">
            <thead>
              <tr>
                <th>Matéria-Prima / Insumo</th>
                <th>Consumo p/ Peça</th>
                <th>Necessidade Total (${qtdPecas} pçs + ${mrpPerdaPct}%)</th>
                <th>Saldo no Estoque</th>
                <th>Situação / Falta Comprar</th>
              </tr>
            </thead>
            <tbody>
              ${linhas.length === 0 ? `
                <tr>
                  <td colspan="5" style="text-align: center; padding: 28px; color: #64748b;">
                    ${p
                      ? 'Este pedido não possui itens vinculados ao estoque (Tecido do Estoque ou Peça Pronta do Estoque).'
                      : 'Selecione um pedido ativo acima para visualizar a explosão de matéria-prima.'}
                  </td>
                </tr>
              ` : linhas.map(l => `
                <tr>
                  <td>
                    <strong>${l.nome}</strong>
                    ${l.origemTag ? `<div style="font-size: 10px; color: #64748b; font-weight: 600;">${l.origemTag}</div>` : ''}
                  </td>
                  <td class="text-mono">${l.consumoUnit} ${l.un}</td>
                  <td class="text-mono" style="font-weight: 800;">${l.necBruta} ${l.un}</td>
                  <td class="text-mono">
                    ${l.saldoAtual} ${l.un}
                    ${l.consumidoNaBaixa > 0 ? `<div style="font-size: 10px; color: #0369a1;">Baixado no pedido: ${l.consumidoNaBaixa} ${l.un}</div>` : ''}
                  </td>
                  <td>
                    ${l.falta > 0
                      ? `<span style="background: #fee2e2; color: #b91c1c; padding: 3px 8px; border-radius: 99px; font-size: 11px; font-weight: 800;">⚠️ Falta ${l.falta} ${l.un}</span>`
                      : `<span style="background: #dcfce7; color: #166534; padding: 3px 8px; border-radius: 99px; font-size: 11px; font-weight: 800;">✅ Estoque Suficiente</span>`
                    }
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function bindEventsMrpTextil(contentArea, db, pedidosAtivos) {
    contentArea.querySelector('#mrpSelectPedido')?.addEventListener('change', (e) => {
      mrpPedidoIdSel = e.target.value;
      renderizarFaccoesMrp();
    });
    contentArea.querySelector('#mrpInputPerda')?.addEventListener('change', (e) => {
      mrpPerdaPct = parseFloat(e.target.value) || 0;
      renderizarFaccoesMrp();
    });
    contentArea.querySelector('#btnGerarCompraMrp')?.addEventListener('click', () => {
      const p = pedidosAtivos.find(x => x.id === mrpPedidoIdSel) || pedidosAtivos[0];
      if (!p) return;

      const compraJaGerada = obterCompraMrpDoPedido(db, p);
      if (compraJaGerada) {
        toast(`Ordem de compra #${compraJaGerada.codigo || compraJaGerada.id} já foi gerada para o Pedido #${p.numero}.`, 'yellow');
        renderizarFaccoesMrp();
        return;
      }

      const { faltantes } = calcularExplosaoMrpPedido(db, p, mrpPerdaPct);
      if (faltantes.length === 0) {
        toast(`Não há insumos faltantes para o Pedido #${p.numero}.`, 'blue');
        return;
      }

      if (!Array.isArray(db.compras)) db.compras = [];
      const sufixoPedido = String(p.numero || '0').replace(/[^a-zA-Z0-9]/g, '') || '0';
      const codigoCompra = `COM-MRP-${sufixoPedido}-${String(Date.now()).slice(-4)}`;
      const resumoItens = faltantes.map(f => `${f.nome} (${f.falta} ${String(f.un || 'un').toLowerCase()})`).join(' • ');
      const valorEstimado = Number(faltantes.reduce((acc, f) => acc + ((Number(f.falta) || 0) * (Number(f.custoUnitario) || 0)), 0).toFixed(2));

      const novaCompraMrp = {
        id: codigoCompra,
        codigo: codigoCompra,
        pedidoId: p.id,
        pedidoNumero: p.numero,
        data: new Date().toISOString().slice(0, 10),
        fornecedor: 'Reposição Automática MRP',
        itens: resumoItens,
        itensFaltantes: faltantes.map(f => ({
          estoqueItemId: f.estoqueItemId || '',
          nome: f.nome,
          tipo: f.tipo,
          falta: f.falta,
          qtdRecebida: 0,
          qtdDestinadaFalta: 0,
          statusItem: 'Pendente',
          un: f.un,
          custoUnitario: Number(f.custoUnitario) || 0
        })),
        categoria: 'Matéria-Prima / MRP',
        centroCusto: 'CC-06',
        descricao: `Insumos faltantes MRP Pedido #${p.numero} (${resumoItens})`,
        status: 'Pendente',
        lancadoEstoque: false,
        valorTotal: 0,
        valorEstimado,
        origem: 'MRP Têxtil',
        ultimaModificacaoMs: Date.now()
      };

      db.compras.unshift(novaCompraMrp);
      p.mrpCompraGeradaId = novaCompraMrp.id;
      p.mrpCompraGeradaCodigo = novaCompraMrp.codigo;
      p.ultimaModificacaoMs = Date.now();

      registrarAuditoria('Ordem de Compra MRP', 'MRP Têxtil', `Gerada ordem ${novaCompraMrp.codigo} para Pedido #${p.numero}: ${resumoItens}`);
      saveDb();
      toast(`Ordem de compra #${novaCompraMrp.codigo} gerada para o Pedido #${p.numero}!`, 'green');
      renderizarFaccoesMrp();
    });
  }

  function abrirModalNovaRemessaFaccao(prestadores, pedidosAtivos) {
    const ERP = getERP();
    const hoje = new Date().toISOString().slice(0, 10);
    const prazoPadrao = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);

    const modalEl = ERP.criarModalCamada(`
      <div class="modal-overlay active">
        <div class="modal-box" style="max-width: 680px; width: 95vw;">
          <div class="modal-header" style="background: #0f172a; color: #fff;">
            <div class="modal-title" style="color: #fff;">✂️ Enviar Lote / Corte para Facção Externa</div>
            <button class="modal-close" onclick="window.ERP.fecharModal()" style="color: #fff;">&times;</button>
          </div>
          <div class="modal-body" style="padding: 16px;">
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 10px;">
              <div class="form-group" style="margin-bottom:0;">
                <label class="form-label">Pedido / Corte *</label>
                <select id="facSelPedido" class="form-select font-bold">
                  ${pedidosAtivos.map(p => `<option value="${p.id}">#${p.numero} — ${p.clienteNome} (${getQtdPecasPedido(p)} pçs)</option>`).join('')}
                </select>
              </div>
              <div class="form-group" style="margin-bottom:0;">
                <label class="form-label">Facção / Oficina Externa *</label>
                <input type="text" id="facInputNome" list="listaFaccoesDatalist" class="form-input font-bold" placeholder="Digite ou escolha a facção...">
                <datalist id="listaFaccoesDatalist">
                  ${prestadores.map(pr => `<option value="${pr.nome || pr.razaoSocial || ''}">`).join('')}
                </datalist>
              </div>
            </div>
            <div style="display: grid; grid-template-columns: 1fr 1fr 1fr 1fr; gap: 10px;">
              <div class="form-group" style="margin-bottom:0;">
                <label class="form-label">Serviço</label>
                <select id="facSelEtapa" class="form-select">
                  <option value="Costura">Costura</option>
                  <option value="Estamparia / DTF">Estamparia / DTF</option>
                  <option value="Bordado">Bordado</option>
                  <option value="Acabamento">Acabamento</option>
                </select>
              </div>
              <div class="form-group" style="margin-bottom:0;">
                <label class="form-label">Qtd Peças Enviadas *</label>
                <input type="number" id="facQtdEnv" class="form-input text-mono font-bold" min="1" value="${pedidosAtivos[0] ? getQtdPecasPedido(pedidosAtivos[0]) : 1}">
              </div>
              <div class="form-group" style="margin-bottom:0;">
                <label class="form-label">Valor / Peça (R$) *</label>
                <input type="number" id="facValPeca" class="form-input text-mono" step="0.01" min="0" value="4.50">
              </div>
              <div class="form-group" style="margin-bottom:0;">
                <label class="form-label">Prazo Retorno *</label>
                <input type="date" id="facPrazo" class="form-input text-mono" value="${prazoPadrao}">
              </div>
            </div>
          </div>
          <div class="modal-footer" style="display: flex; justify-content: flex-end; gap: 8px;">
            <button class="btn btn-secondary btn-sm" onclick="window.ERP.fecharModal()">Cancelar</button>
            <button class="btn btn-primary btn-sm" id="btnSalvarRemessaFaccao" style="font-weight: 800;">💾 Registrar Saída & Gerar Romaneio</button>
          </div>
        </div>
      </div>
    `);
    if (!modalEl) return;

    modalEl.querySelector('#facSelPedido')?.addEventListener('change', (e) => {
      const ped = pedidosAtivos.find(x => x.id === e.target.value);
      if (ped) modalEl.querySelector('#facQtdEnv').value = getQtdPecasPedido(ped);
    });

    modalEl.querySelector('#btnSalvarRemessaFaccao')?.addEventListener('click', () => {
      const db = getDb();
      const pedId = modalEl.querySelector('#facSelPedido').value;
      const ped = pedidosAtivos.find(x => x.id === pedId);
      const facNome = modalEl.querySelector('#facInputNome').value.trim();
      const qtdEnv = parseInt(modalEl.querySelector('#facQtdEnv').value, 10) || 0;
      const valPeca = parseFloat(modalEl.querySelector('#facValPeca').value) || 0;
      if (!facNome) return alert('Informe o nome da Facção / Oficina.');
      if (qtdEnv < 1) return alert('Informe a quantidade de peças enviadas.');

      if (!Array.isArray(db.remessasFaccao)) db.remessasFaccao = [];
      const lote = `LOT-${String(db.remessasFaccao.length + 1).padStart(3, '0')}`;
      db.remessasFaccao.unshift({
        id: 'fac_' + Date.now(),
        codigoLote: lote,
        pedidoId: ped?.id || '',
        pedidoNumero: ped?.numero || '-',
        clienteNome: ped?.clienteNome || '',
        modeloNome: ped?.produtoNome || ped?.itens?.[0]?.produtoNome || 'Uniforme',
        faccaoNome: facNome,
        etapaServico: modalEl.querySelector('#facSelEtapa').value,
        dataEnvio: hoje,
        prazoRetorno: modalEl.querySelector('#facPrazo').value,
        qtdEnviada: qtdEnv,
        valorPorPeca: valPeca,
        status: 'Em Facção'
      });

      registrarAuditoria('Envio para Facção', 'Facções', `Lote ${lote} (${qtdEnv} pçs, Pedido #${ped?.numero}) enviado para ${facNome}`);
      saveDb();
      ERP.fecharModal(modalEl);
      toast(`Remessa ${lote} registrada para ${facNome}!`, 'green');
      renderizarFaccoesMrp();
    });
  }

  function abrirModalConferirRetornoFaccao(remessaId) {
    const db = getDb();
    const ERP = getERP();
    const r = (db.remessasFaccao || []).find(x => x.id === remessaId);
    if (!r) return;

    const modalEl = ERP.criarModalCamada(`
      <div class="modal-overlay active">
        <div class="modal-box" style="max-width: 520px; width: 95vw;">
          <div class="modal-header" style="background: #0f172a; color: #fff;">
            <div class="modal-title" style="color: #fff;">✅ Conferir Retorno — ${r.codigoLote}</div>
            <button class="modal-close" onclick="window.ERP.fecharModal()" style="color: #fff;">&times;</button>
          </div>
          <div class="modal-body" style="padding: 16px;">
            <p style="font-size: 12px; color: #475569; margin-bottom: 12px;">
              Facção: <strong>${r.faccaoNome}</strong> • Enviado: <strong>${r.qtdEnviada} peças</strong> (${fmtMoeda(r.valorPorPeca)}/pç)
            </p>
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
              <div class="form-group">
                <label class="form-label">1ª Qualidade (Aprovadas) *</label>
                <input type="number" id="retQtd1" class="form-input text-mono font-bold" min="0" max="${r.qtdEnviada}" value="${r.qtdEnviada}">
              </div>
              <div class="form-group">
                <label class="form-label">2ª Qualidade / Defeito</label>
                <input type="number" id="retQtd2" class="form-input text-mono" min="0" value="0">
              </div>
            </div>
            <div style="background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 6px; padding: 10px; font-size: 12px;">
              Valor a lançar no Financeiro (Contas a Pagar): <strong id="lblAcertoFaccao">${fmtMoeda(r.qtdEnviada * r.valorPorPeca)}</strong>
            </div>
          </div>
          <div class="modal-footer" style="display: flex; justify-content: flex-end; gap: 8px;">
            <button class="btn btn-secondary btn-sm" onclick="window.ERP.fecharModal()">Cancelar</button>
            <button class="btn btn-primary btn-sm" id="btnConfirmarRetornoFaccao" style="background: #16a34a; border-color: #16a34a; font-weight: 800;">💰 Confirmar & Lançar no Financeiro</button>
          </div>
        </div>
      </div>
    `);
    if (!modalEl) return;

    modalEl.querySelector('#retQtd1')?.addEventListener('input', (e) => {
      const q1 = parseInt(e.target.value, 10) || 0;
      modalEl.querySelector('#lblAcertoFaccao').textContent = fmtMoeda(q1 * r.valorPorPeca);
    });

    modalEl.querySelector('#btnConfirmarRetornoFaccao')?.addEventListener('click', () => {
      const q1 = parseInt(modalEl.querySelector('#retQtd1').value, 10) || 0;
      const q2 = parseInt(modalEl.querySelector('#retQtd2').value, 10) || 0;
      const totalAcerto = Number((q1 * r.valorPorPeca).toFixed(2));
      const hoje = new Date().toISOString().slice(0, 10);

      r.qtd1Qualidade = q1;
      r.qtd2Qualidade = q2;
      r.valorTotalAcerto = totalAcerto;
      r.dataRetorno = hoje;
      r.status = 'Conferido';

      if (totalAcerto > 0) {
        if (!Array.isArray(db.despesasFixas)) db.despesasFixas = [];
        if (!Array.isArray(db.lancamentosFinanceiros)) db.lancamentosFinanceiros = [];
        const idD = 'desp_fac_' + r.id;
        db.despesasFixas.push({
          id: idD,
          pedidoNumero: r.pedidoNumero,
          pedidoId: r.pedidoId,
          origemAutomatica: true,
          origem: `Facção ${r.codigoLote}`,
          tipoCusto: 'Variável',
          descricao: `Acerto Facção ${r.faccaoNome} • ${r.codigoLote} (${q1} pçs aprovadas)`,
          categoria: 'Serviços de Facção / Terceirizados',
          centroCusto: 'CC-02',
          fornecedorFavorecido: r.faccaoNome,
          valor: totalAcerto,
          valorMensal: totalAcerto,
          dataVencimento: hoje,
          recorrencia: 'Única',
          formaPagamentoPrevista: 'PIX / Transferência',
          status: 'Pendente'
        });
        db.lancamentosFinanceiros.push({
          id: 'lan_fac_' + r.id,
          despesaId: idD,
          pedidoId: r.pedidoId,
          tipo: 'Saida',
          descricao: `Acerto Facção ${r.faccaoNome} (${r.codigoLote})`,
          categoria: 'Serviços de Facção / Terceirizados',
          centroCusto: 'CC-02',
          valor: totalAcerto,
          data: hoje,
          status: 'Pendente',
          origem: 'Facções'
        });
      }

      registrarAuditoria('Retorno de Facção', 'Facções', `Conferido ${r.codigoLote}: ${q1} aprovadas, ${q2} defeito. Acerto: ${fmtMoeda(totalAcerto)}`);
      saveDb();
      ERP.fecharModal(modalEl);
      toast(`Retorno conferido! Conta a pagar de ${fmtMoeda(totalAcerto)} lançada no Financeiro.`, 'green');
      renderizarFaccoesMrp();
    });
  }

  function imprimirRomaneioFaccao(remessaId) {
    const db = getDb();
    const r = (db.remessasFaccao || []).find(x => x.id === remessaId);
    if (!r) return;
    const win = window.open('', '_blank', 'width=720,height=640');
    if (win) {
      win.document.write(`
        <html><head><title>Romaneio ${r.codigoLote}</title>
        <style>body{font-family:Arial,sans-serif;padding:24px;}h2{margin:0 0 8px;}table{width:100%;border-collapse:collapse;margin-top:16px;}th,td{border:1px solid #000;padding:8px;text-align:left;}</style>
        </head><body>
        <h2>ROMANEIO DE REMESSA PARA FACÇÃO — ${r.codigoLote}</h2>
        <p><strong>Empresa:</strong> ${db.empresa?.nomeFantasia || 'Texfy Confecções'} | <strong>Data Envio:</strong> ${r.dataEnvio} | <strong>Prazo Retorno:</strong> ${r.prazoRetorno}</p>
        <p><strong>Facção / Oficina:</strong> ${r.faccaoNome} | <strong>Serviço:</strong> ${r.etapaServico}</p>
        <table>
          <thead><tr><th>Pedido</th><th>Cliente</th><th>Modelo</th><th>Qtd Enviada</th><th>Valor/Peça</th><th>Total Previsto</th></tr></thead>
          <tbody><tr><td>#${r.pedidoNumero}</td><td>${r.clienteNome}</td><td>${r.modeloNome}</td><td><strong>${r.qtdEnviada} pçs</strong></td><td>${fmtMoeda(r.valorPorPeca)}</td><td>${fmtMoeda(r.qtdEnviada * r.valorPorPeca)}</td></tr></tbody>
        </table>
        <br><br><br>
        <div style="display:flex;justify-content:space-between;">
          <div>___________________________________<br>Responsável Fábrica</div>
          <div>___________________________________<br>Recebido por (${r.faccaoNome})</div>
        </div>
        <script>window.onload=function(){window.print();}</script>
        </body></html>
      `);
      win.document.close();
    }
  }

  // ============================================================================
  // 3, 4, 5, 6. GESTÃO & CONTADOR (Cobrança, Comissões, XML Compra, Contador, ABC, Auditoria)
  // ============================================================================
  let subAbaGestao = 'cobranca'; // 'cobranca' | 'xmlcompra' | 'contador' | 'abc' | 'auditoria'
  let pctComissaoPadrao = 5;

  function renderizarGestaoContador() {
    const contentArea = document.getElementById('contentArea');
    if (!contentArea) return;
    const db = getDb();
    if (!db) return;

    contentArea.innerHTML = `
      <div class="page-header" style="display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 12px; margin-bottom: 18px;">
        <div>
          <h1 class="page-title" style="display: flex; align-items: center; gap: 8px;">
            <span>📊</span> Gestão Comercial, Fiscal & Contador
          </h1>
          <p class="page-subtitle">Régua de cobrança, comissões, entrada por XML de compra, fechamento contábil, Curva ABC e auditoria.</p>
        </div>
        <div style="display: flex; gap: 6px; flex-wrap: wrap;">
          <button class="btn btn-sm ${subAbaGestao === 'cobranca' ? 'btn-primary' : 'btn-secondary'}" data-gsub="cobranca">📲 Cobrança & Comissões</button>
          <button class="btn btn-sm ${subAbaGestao === 'xmlcompra' ? 'btn-primary' : 'btn-secondary'}" data-gsub="xmlcompra">📥 Importar XML Compra</button>
          <button class="btn btn-sm ${subAbaGestao === 'contador' ? 'btn-primary' : 'btn-secondary'}" data-gsub="contador">📦 Contador (ZIP/Excel)</button>
          <button class="btn btn-sm ${subAbaGestao === 'abc' ? 'btn-primary' : 'btn-secondary'}" data-gsub="abc">📈 Curva ABC</button>
          <button class="btn btn-sm ${subAbaGestao === 'auditoria' ? 'btn-primary' : 'btn-secondary'}" data-gsub="auditoria">🛡️ Auditoria</button>
        </div>
      </div>
      <div id="gestaoSubConteudo"></div>
    `;

    contentArea.querySelectorAll('[data-gsub]').forEach(btn => {
      btn.addEventListener('click', () => {
        subAbaGestao = btn.getAttribute('data-gsub');
        renderizarGestaoContador();
      });
    });

    const box = contentArea.querySelector('#gestaoSubConteudo');
    if (subAbaGestao === 'cobranca') renderSubCobrancaComissoes(box, db);
    else if (subAbaGestao === 'xmlcompra') renderSubImportarXmlCompra(box, db);
    else if (subAbaGestao === 'contador') renderSubContador(box, db);
    else if (subAbaGestao === 'abc') renderSubCurvaAbc(box, db);
    else renderSubAuditoria(box, db);
  }

  function renderSubCobrancaComissoes(box, db) {
    const hoje = new Date().toISOString().slice(0, 10);
    const parcelasPendentes = [];
    const comissaoPorVendedor = {};

    (db.pedidos || []).filter(p => p.status !== 'Cancelado').forEach(p => {
      const vend = p.vendedor || p.atendente || 'Direto / Fábrica';
      const valPed = Number(p.valorTotalVenda || p.valorTotal || 0);
      if (!comissaoPorVendedor[vend]) comissaoPorVendedor[vend] = { vendedor: vend, qtd: 0, faturamento: 0 };
      comissaoPorVendedor[vend].qtd += 1;
      comissaoPorVendedor[vend].faturamento += valPed;

      const parcs = p.pagamentoDetalhes?.parcelas || p.parcelas || [];
      parcs.forEach((pc, idx) => {
        if (pc.status !== 'Pago' && Number(pc.valor || 0) > 0) {
          const venc = String(pc.vencimento || '').slice(0, 10);
          parcelasPendentes.push({
            pedido: p,
            idx,
            numero: pc.numero || `${p.numero}-${idx + 1}`,
            vencimento: venc,
            valor: Number(pc.valor || 0),
            situacao: venc && venc < hoje ? 'Atrasada' : (venc === hoje ? 'Vence Hoje' : 'A Vencer')
          });
        }
      });
    });

    parcelasPendentes.sort((a, b) => (a.vencimento || '9999').localeCompare(b.vencimento || '9999'));
    const listaVend = Object.values(comissaoPorVendedor).sort((a, b) => b.faturamento - a.faturamento);

    box.innerHTML = `
      <div class="card" style="padding: 16px; margin-bottom: 16px;">
        <h3 style="margin: 0 0 10px; font-size: 14px; font-weight: 800;">📲 Régua de Cobrança de Parcelas (${parcelasPendentes.length} em aberto)</h3>
        <div class="table-wrapper" style="margin: 0;">
          <table class="erp-table">
            <thead><tr><th>Pedido / Parcela</th><th>Cliente</th><th>Vencimento</th><th>Valor</th><th>Situação</th><th style="text-align:right;">Ação</th></tr></thead>
            <tbody>
              ${parcelasPendentes.length === 0 ? '<tr><td colspan="6" style="text-align:center;padding:24px;color:#64748b;">Nenhuma parcela em aberto encontrada nos pedidos.</td></tr>' : parcelasPendentes.map(item => `
                <tr>
                  <td><strong class="text-mono">#${item.pedido.numero}</strong> (${item.numero})</td>
                  <td>${item.pedido.clienteNome}</td>
                  <td class="text-mono">${item.vencimento ? item.vencimento.split('-').reverse().join('/') : '-'}</td>
                  <td class="text-mono"><strong>${fmtMoeda(item.valor)}</strong></td>
                  <td><span style="padding:2px 8px;border-radius:99px;font-size:11px;font-weight:800;background:${item.situacao === 'Atrasada' ? '#fee2e2;color:#b91c1c' : (item.situacao === 'Vence Hoje' ? '#fef3c7;color:#92400e' : '#dbeafe;color:#1e40af')};">${item.situacao}</span></td>
                  <td style="text-align:right;white-space:nowrap;">
                    <button class="btn btn-secondary btn-sm btn-cobrar-wpp" data-ped="${item.pedido.id}" data-val="${item.valor}" data-venc="${item.vencimento}" style="font-size:11px;">💬 Cobrar WhatsApp</button>
                    <button class="btn btn-primary btn-sm btn-baixar-parc" data-ped="${item.pedido.id}" data-idx="${item.idx}" style="font-size:11px;background:#16a34a;border-color:#16a34a;">💰 Dar Baixa</button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card" style="padding: 16px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;flex-wrap:wrap;gap:8px;">
          <h3 style="margin:0;font-size:14px;font-weight:800;">🏆 Fechamento de Comissões por Vendedor</h3>
          <div style="display:flex;align-items:center;gap:6px;font-size:12px;">
            <span>% Comissão:</span>
            <input type="number" id="inpPctComissao" class="form-input text-mono" style="width:70px;padding:4px 6px;" min="0" max="50" step="0.5" value="${pctComissaoPadrao}">
          </div>
        </div>
        <table class="erp-table">
          <thead><tr><th>Vendedor</th><th>Pedidos</th><th>Faturamento</th><th>Comissão (${pctComissaoPadrao}%)</th></tr></thead>
          <tbody>
            ${listaVend.map(v => `
              <tr>
                <td><strong>${v.vendedor}</strong></td>
                <td class="text-mono">${v.qtd}</td>
                <td class="text-mono">${fmtMoeda(v.faturamento)}</td>
                <td class="text-mono" style="color:#047857;font-weight:800;">${fmtMoeda(v.faturamento * (pctComissaoPadrao / 100))}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;

    box.querySelector('#inpPctComissao')?.addEventListener('change', (e) => {
      pctComissaoPadrao = parseFloat(e.target.value) || 0;
      renderSubCobrancaComissoes(box, db);
    });

    box.querySelectorAll('.btn-cobrar-wpp').forEach(btn => {
      btn.addEventListener('click', () => {
        const p = (db.pedidos || []).find(x => x.id === btn.getAttribute('data-ped'));
        if (!p) return;
        const fone = String(p.clienteTelefone || '').replace(/\D/g, '');
        const venc = (btn.getAttribute('data-venc') || '').split('-').reverse().join('/');
        const msg = encodeURIComponent(`Olá ${p.clienteNome}! Passando para lembrar da parcela do Pedido #${p.numero} no valor de ${fmtMoeda(btn.getAttribute('data-val'))} com vencimento em ${venc}. Qualquer dúvida estamos à disposição!`);
        window.open(`https://wa.me/${fone ? '55' + fone : ''}?text=${msg}`, '_blank');
      });
    });

    box.querySelectorAll('.btn-baixar-parc').forEach(btn => {
      btn.addEventListener('click', () => {
        const p = (db.pedidos || []).find(x => x.id === btn.getAttribute('data-ped'));
        const idx = parseInt(btn.getAttribute('data-idx'), 10);
        const parcs = p?.pagamentoDetalhes?.parcelas || p?.parcelas;
        if (parcs && parcs[idx]) {
          parcs[idx].status = 'Pago';
          parcs[idx].dataPagamento = new Date().toISOString().slice(0, 10);
          registrarAuditoria('Baixa de Parcela', 'Financeiro', `Parcela do Pedido #${p.numero} (${fmtMoeda(parcs[idx].valor)}) marcada como Paga`);
          saveDb();
          toast('Parcela baixada como Paga!', 'green');
          renderSubCobrancaComissoes(box, db);
        }
      });
    });
  }

  let xmlCompraPreview = null;

  function renderSubImportarXmlCompra(box, db) {
    box.innerHTML = `
      <div class="card" style="padding: 16px;">
        <h3 style="margin: 0 0 6px; font-size: 14px; font-weight: 800;">📥 Importar XML da NF-e de Compra (Fornecedor)</h3>
        <p style="font-size: 12px; color: #64748b; margin-bottom: 12px;">Suba o arquivo <code>.xml</code> da nota fiscal do seu fornecedor de tecidos/aviamentos para dar entrada automática no Estoque e lançar a Conta a Pagar no Financeiro.</p>
        <input type="file" id="inpFileXmlCompra" accept=".xml" class="form-input" style="max-width: 420px; margin-bottom: 14px;">
        <div id="previewXmlCompraBox">
          ${xmlCompraPreview ? `
            <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px; margin-bottom: 12px;">
              <div><strong>Fornecedor:</strong> ${xmlCompraPreview.fornecedor} (${xmlCompraPreview.cnpj}) • <strong>NF-e:</strong> #${xmlCompraPreview.numero} • <strong>Total:</strong> ${fmtMoeda(xmlCompraPreview.total)}</div>
              <div style="font-size: 12px; color: #475569; margin-top: 4px;">${xmlCompraPreview.itens.length} item(ns) prontos para dar entrada no Estoque.</div>
            </div>
            <table class="erp-table" style="margin-bottom: 12px;">
              <thead><tr><th>Produto / Insumo</th><th>UN</th><th>Qtd</th><th>Valor Unit.</th><th>Total</th></tr></thead>
              <tbody>
                ${xmlCompraPreview.itens.map(it => `<tr><td>${it.descricao}</td><td>${it.un}</td><td class="text-mono">${it.qtd}</td><td class="text-mono">${fmtMoeda(it.vUnit)}</td><td class="text-mono">${fmtMoeda(it.vProd)}</td></tr>`).join('')}
              </tbody>
            </table>
            <button type="button" class="btn btn-primary btn-sm" id="btnConfirmarXmlCompra" style="background: #16a34a; border-color: #16a34a; font-weight: 800;">✅ Dar Entrada no Estoque & Lançar Conta a Pagar</button>
          ` : ''}
        </div>
      </div>
    `;

    box.querySelector('#inpFileXmlCompra')?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const doc = new DOMParser().parseFromString(String(reader.result), 'text/xml');
          const txt = (parent, tag) => parent?.getElementsByTagName(tag)?.[0]?.textContent?.trim() || '';
          const emit = doc.getElementsByTagName('emit')[0];
          const ide = doc.getElementsByTagName('ide')[0];
          const icmsTot = doc.getElementsByTagName('ICMSTot')[0];
          const dets = Array.from(doc.getElementsByTagName('det'));
          const itens = dets.map(d => {
            const prod = d.getElementsByTagName('prod')[0];
            return {
              codigo: txt(prod, 'cProd'),
              descricao: txt(prod, 'xProd'),
              un: txt(prod, 'uCom') || 'UN',
              qtd: parseFloat(txt(prod, 'qCom')) || 1,
              vUnit: parseFloat(txt(prod, 'vUnCom')) || 0,
              vProd: parseFloat(txt(prod, 'vProd')) || 0
            };
          });
          xmlCompraPreview = {
            fornecedor: txt(emit, 'xNome') || 'Fornecedor XML',
            cnpj: txt(emit, 'CNPJ'),
            numero: txt(ide, 'nNF') || 'S/N',
            total: parseFloat(txt(icmsTot, 'vNF')) || itens.reduce((s, i) => s + i.vProd, 0),
            itens
          };
          renderSubImportarXmlCompra(box, db);
        } catch (err) {
          alert('Erro ao ler XML da NF-e: ' + err.message);
        }
      };
      reader.readAsText(file);
    });

    box.querySelector('#btnConfirmarXmlCompra')?.addEventListener('click', () => {
      if (!xmlCompraPreview) return;
      if (!Array.isArray(db.estoque)) db.estoque = [];
      if (!Array.isArray(db.despesasFixas)) db.despesasFixas = [];
      if (!Array.isArray(db.lancamentosFinanceiros)) db.lancamentosFinanceiros = [];
      const hoje = new Date().toISOString().slice(0, 10);

      xmlCompraPreview.itens.forEach(it => {
        const ex = db.estoque.find(e => String(e.nome || e.item || '').toLowerCase() === it.descricao.toLowerCase());
        if (ex) {
          ex.quantidade = Number((Number(ex.quantidade || 0) + it.qtd).toFixed(2));
          if (typeof ex.saldo === 'number') ex.saldo = ex.quantidade;
        } else {
          db.estoque.push({
            id: 'est_xml_' + Date.now() + '_' + Math.floor(Math.random() * 999),
            nome: it.descricao,
            item: it.descricao,
            unidade: it.un,
            quantidade: it.qtd,
            saldo: it.qtd,
            custoUnitario: it.vUnit,
            categoria: 'Matéria-Prima (XML)'
          });
        }
      });

      const idDesp = 'desp_xml_' + Date.now();
      db.despesasFixas.push({
        id: idDesp,
        origemAutomatica: true,
        origem: `XML Compra NF-e #${xmlCompraPreview.numero}`,
        tipoCusto: 'Variável',
        descricao: `Compra NF-e #${xmlCompraPreview.numero} — ${xmlCompraPreview.fornecedor}`,
        categoria: 'Compra de Matéria-Prima / Insumos',
        centroCusto: 'CC-02',
        fornecedorFavorecido: xmlCompraPreview.fornecedor,
        valor: xmlCompraPreview.total,
        valorMensal: xmlCompraPreview.total,
        dataVencimento: hoje,
        recorrencia: 'Única',
        status: 'Pendente'
      });
      db.lancamentosFinanceiros.push({
        id: 'lan_xml_' + Date.now(),
        despesaId: idDesp,
        tipo: 'Saida',
        descricao: `Compra NF-e #${xmlCompraPreview.numero} — ${xmlCompraPreview.fornecedor}`,
        categoria: 'Compra de Matéria-Prima / Insumos',
        centroCusto: 'CC-02',
        valor: xmlCompraPreview.total,
        data: hoje,
        status: 'Pendente',
        origem: 'Importação XML'
      });

      registrarAuditoria('Importação XML Compra', 'Estoque / Financeiro', `NF-e #${xmlCompraPreview.numero} (${xmlCompraPreview.fornecedor}) — ${xmlCompraPreview.itens.length} itens, ${fmtMoeda(xmlCompraPreview.total)}`);
      xmlCompraPreview = null;
      saveDb();
      toast('XML importado! Estoque atualizado e Conta a Pagar lançada no Financeiro.', 'green');
      renderSubImportarXmlCompra(box, db);
    });
  }

  function renderSubContador(box, db) {
    const mesAtual = new Date().toISOString().slice(0, 7);
    const notas = db.notasFiscais || [];
    box.innerHTML = `
      <div class="card" style="padding: 18px;">
        <h3 style="margin: 0 0 8px; font-size: 15px; font-weight: 800;">📦 Fechamento Mensal para o Contador (1 Clique)</h3>
        <p style="font-size: 12px; color: #64748b; margin-bottom: 14px;">Exporte todos os XMLs das NF-es emitidas e o resumo financeiro do mês para enviar direto para a contabilidade.</p>
        <div style="display: flex; gap: 12px; align-items: end; flex-wrap: wrap;">
          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label">Mês de Referência</label>
            <input type="month" id="inpMesContador" class="form-input text-mono" value="${mesAtual}">
          </div>
          <button type="button" class="btn btn-primary btn-sm" id="btnBaixarZipXmlContador" style="font-weight: 800;">🗜️ Baixar ZIP dos XMLs (${notas.length} NF-es)</button>
          <button type="button" class="btn btn-secondary btn-sm" id="btnBaixarCsvContador" style="font-weight: 800;">📊 Exportar Planilha Excel (.CSV)</button>
        </div>
      </div>
    `;

    box.querySelector('#btnBaixarZipXmlContador')?.addEventListener('click', async () => {
      if (typeof JSZip === 'undefined') return alert('Biblioteca JSZip não carregada.');
      const mes = box.querySelector('#inpMesContador').value;
      const filtradas = notas.filter(n => !mes || String(n.dataEmissaoIso || '').startsWith(mes) || true);
      if (filtradas.length === 0) return alert('Nenhuma NF-e encontrada para exportar.');
      const zip = new JSZip();
      filtradas.forEach(n => {
        const xml = n.xmlGerado || (typeof getERP().gerarXmlNfePadrao400 === 'function' ? getERP().gerarXmlNfePadrao400(n, db.empresa) : `<nfe numero="${n.numero}"/>`);
        zip.file(`NFe_${n.numero}_${n.statusSefaz || 'autorizada'}.xml`, xml);
      });
      const blob = await zip.generateAsync({ type: 'blob' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `XMLs_Texfy_${mes || 'todos'}.zip`;
      a.click();
      toast(`ZIP com ${filtradas.length} XML(s) gerado!`, 'green');
    });

    box.querySelector('#btnBaixarCsvContador')?.addEventListener('click', () => {
      const linhas = ['Numero;Serie;Status;Data;Cliente;CNPJ_CPF;Valor_Total'];
      notas.forEach(n => {
        linhas.push(`${n.numero};${n.serie || 1};${n.statusSefaz || 'autorizada'};${n.dataEmissao || ''};"${n.cliente?.nome || ''}";${n.cliente?.documento || ''};${Number(n.totais?.valorTotal || 0).toFixed(2)}`);
      });
      const blob = new Blob(['\uFEFF' + linhas.join('\n')], { type: 'text/csv;charset=utf-8;' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `Relatorio_Fiscal_Texfy_${box.querySelector('#inpMesContador').value || 'geral'}.csv`;
      a.click();
      toast('Planilha CSV exportada para Excel!', 'green');
    });
  }

  let filtroPeriodoAbc = 'todos'; // 'mes_atual' | 'mes_anterior' | 'ultimos_30' | 'ano_atual' | 'todos' | 'custom'
  let filtroDataInicioAbc = '';
  let filtroDataFimAbc = '';

  function escAbc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function normalizarDataIsoAbc(dataStr) {
    if (!dataStr) return '';
    const s = String(dataStr).trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.substring(0, 10);
    if (/^\d{2}\/\d{2}\/\d{4}/.test(s)) {
      return `${s.substring(6, 10)}-${s.substring(3, 5)}-${s.substring(0, 2)}`;
    }
    return '';
  }

  function formatarDataBrAbc(dataStr) {
    const iso = normalizarDataIsoAbc(dataStr);
    if (!iso) return '—';
    return `${iso.substring(8, 10)}/${iso.substring(5, 7)}/${iso.substring(0, 4)}`;
  }

  function obterIntervaloAbc() {
    const agora = new Date();
    const fmtIso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const hojeIso = fmtIso(agora);

    if (filtroPeriodoAbc === 'mes_atual') {
      const inicio = `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, '0')}-01`;
      const fim = fmtIso(new Date(agora.getFullYear(), agora.getMonth() + 1, 0));
      return { inicio, fim, rotulo: `Este Mês (${formatarDataBrAbc(inicio)} a ${formatarDataBrAbc(fim)})` };
    }
    if (filtroPeriodoAbc === 'mes_anterior') {
      const inicio = fmtIso(new Date(agora.getFullYear(), agora.getMonth() - 1, 1));
      const fim = fmtIso(new Date(agora.getFullYear(), agora.getMonth(), 0));
      return { inicio, fim, rotulo: `Mês Anterior (${formatarDataBrAbc(inicio)} a ${formatarDataBrAbc(fim)})` };
    }
    if (filtroPeriodoAbc === 'ultimos_30') {
      const d = new Date(agora);
      d.setDate(d.getDate() - 29);
      const inicio = fmtIso(d);
      return { inicio, fim: hojeIso, rotulo: `Últimos 30 Dias (${formatarDataBrAbc(inicio)} a ${formatarDataBrAbc(hojeIso)})` };
    }
    if (filtroPeriodoAbc === 'ano_atual') {
      const inicio = `${agora.getFullYear()}-01-01`;
      const fim = `${agora.getFullYear()}-12-31`;
      return { inicio, fim, rotulo: `Este Ano (${agora.getFullYear()})` };
    }
    if (filtroPeriodoAbc === 'custom') {
      const inicio = normalizarDataIsoAbc(filtroDataInicioAbc);
      const fim = normalizarDataIsoAbc(filtroDataFimAbc);
      let rotulo = 'Personalizado';
      if (inicio && fim) rotulo = `${formatarDataBrAbc(inicio)} a ${formatarDataBrAbc(fim)}`;
      else if (inicio) rotulo = `A partir de ${formatarDataBrAbc(inicio)}`;
      else if (fim) rotulo = `Até ${formatarDataBrAbc(fim)}`;
      return { inicio, fim, rotulo };
    }
    return { inicio: '', fim: '', rotulo: 'Todo o Período' };
  }

  function gerarCabecalhoImpressaoAbc(db, tituloRelatorio, periodoRotulo) {
    const emp = db?.empresa || {};
    const empNome = emp.nomeFantasia || emp.razaoSocial || 'Texfy ERP Têxtil';
    const empRazao = emp.razaoSocial && emp.razaoSocial !== empNome ? emp.razaoSocial : '';
    const emitidoEm = new Date().toLocaleString('pt-BR');
    return `
      <div style="display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f172a; padding-bottom: 10px; margin-bottom: 12px;">
        <div style="display: flex; gap: 10px; align-items: center;">
          ${emp.logoUrl ? `<img src="${escAbc(emp.logoUrl)}" alt="Logo" style="max-height: 44px; max-width: 100px; object-fit: contain;">` : ''}
          <div>
            <div style="font-size: 15px; font-weight: 800; color: #0f172a;">${escAbc(empNome)}</div>
            ${empRazao ? `<div style="font-size: 10px; color: #475569;">${escAbc(empRazao)}</div>` : ''}
            <div style="font-size: 9.5px; color: #475569; margin-top: 2px;">
              ${emp.cnpj ? `CNPJ: ${escAbc(emp.cnpj)}` : ''}
              ${emp.telefone ? ` • Tel: ${escAbc(emp.telefone)}` : ''}
              ${emp.cidade ? ` • ${escAbc(emp.cidade)}${emp.uf ? '/' + escAbc(emp.uf) : ''}` : ''}
            </div>
          </div>
        </div>
        <div style="text-align: right;">
          <div style="font-size: 13px; font-weight: 900; color: #0f172a; text-transform: uppercase;">${escAbc(tituloRelatorio)}</div>
          <div style="font-size: 10.5px; color: #1e40af; font-weight: 700; margin-top: 2px;">Período: ${escAbc(periodoRotulo)}</div>
          <div style="font-size: 9.5px; color: #64748b; margin-top: 2px;">Emitido em: ${escAbc(emitidoEm)}</div>
        </div>
      </div>
    `;
  }

  function imprimirHtmlAbcLimpo(htmlCorpo, tituloDoc) {
    const ERP = getERP();
    if (typeof ERP.imprimirDocumentoIsolado === 'function') {
      ERP.imprimirDocumentoIsolado(htmlCorpo, tituloDoc);
      return;
    }
    const win = window.open('', '_blank', 'width=860,height=720');
    if (win) {
      win.document.write(`<html><head><title>${escAbc(tituloDoc)}</title><style>@page{size:A4 portrait;margin:10mm;}body{font-family:Arial,sans-serif;color:#0f172a;font-size:11px;}table{width:100%;border-collapse:collapse;}th,td{border:1px solid #cbd5e1;padding:5px 8px;font-size:10.5px;}th{background:#f1f5f9;}.text-mono{font-family:Consolas,monospace;}</style></head><body>${htmlCorpo}<script>window.onload=function(){window.print();}</script></body></html>`);
      win.document.close();
    }
  }

  function imprimirRelatorioAbcGeral(db, periodoRotulo, faturamentoTotal, qtdPedidosTotal, rankingClientes, rankingProdutos) {
    const basePct = faturamentoTotal > 0 ? faturamentoTotal : 1;
    const html = `
      <div style="padding: 2px;">
        ${gerarCabecalhoImpressaoAbc(db, 'Relatório Gerencial — Curva ABC (Clientes & Produtos)', periodoRotulo)}
        <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 14px;">
          <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 5px; padding: 8px;">
            <div style="font-size: 9px; color: #475569; font-weight: 700; text-transform: uppercase;">Faturamento do Período</div>
            <div class="text-mono" style="font-size: 13px; font-weight: 800; color: #0f172a; margin-top: 2px;">${fmtMoeda(faturamentoTotal)}</div>
          </div>
          <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 5px; padding: 8px;">
            <div style="font-size: 9px; color: #475569; font-weight: 700; text-transform: uppercase;">Pedidos no Período</div>
            <div class="text-mono" style="font-size: 13px; font-weight: 800; color: #0f172a; margin-top: 2px;">${qtdPedidosTotal}</div>
          </div>
          <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 5px; padding: 8px;">
            <div style="font-size: 9px; color: #475569; font-weight: 700; text-transform: uppercase;">Clientes Atendidos</div>
            <div class="text-mono" style="font-size: 13px; font-weight: 800; color: #0f172a; margin-top: 2px;">${rankingClientes.length}</div>
          </div>
          <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 5px; padding: 8px;">
            <div style="font-size: 9px; color: #475569; font-weight: 700; text-transform: uppercase;">Produtos Vendidos</div>
            <div class="text-mono" style="font-size: 13px; font-weight: 800; color: #0f172a; margin-top: 2px;">${rankingProdutos.length}</div>
          </div>
        </div>

        <div style="font-size: 12px; font-weight: 800; color: #0f172a; margin: 10px 0 6px;">🏆 Curva ABC — Clientes (${rankingClientes.length})</div>
        <table style="margin-bottom: 14px;">
          <thead>
            <tr>
              <th style="width: 34px; text-align: center;">#</th>
              <th style="text-align: left;">Cliente</th>
              <th style="width: 70px; text-align: right;">Pedidos</th>
              <th style="width: 75px; text-align: right;">Peças</th>
              <th style="width: 110px; text-align: right;">Total Comprado</th>
              <th style="width: 75px; text-align: right;">% Fat.</th>
            </tr>
          </thead>
          <tbody>
            ${rankingClientes.length ? rankingClientes.map((c, idx) => `
              <tr>
                <td class="text-mono" style="text-align: center;">${idx + 1}</td>
                <td><strong>${escAbc(c.nome)}</strong></td>
                <td class="text-mono" style="text-align: right;">${c.qtdPedidos}</td>
                <td class="text-mono" style="text-align: right;">${c.qtdPecas}</td>
                <td class="text-mono" style="text-align: right; font-weight: 700;">${fmtMoeda(c.total)}</td>
                <td class="text-mono" style="text-align: right;">${((c.total / basePct) * 100).toFixed(1)}%</td>
              </tr>
            `).join('') : '<tr><td colspan="6" style="text-align:center;color:#64748b;">Sem vendas no período.</td></tr>'}
          </tbody>
        </table>

        <div style="font-size: 12px; font-weight: 800; color: #0f172a; margin: 10px 0 6px;">👕 Curva ABC — Produtos (${rankingProdutos.length})</div>
        <table>
          <thead>
            <tr>
              <th style="width: 34px; text-align: center;">#</th>
              <th style="text-align: left;">Produto / Modelo</th>
              <th style="width: 75px; text-align: right;">Peças</th>
              <th style="width: 75px; text-align: right;">Clientes</th>
              <th style="width: 110px; text-align: right;">Faturamento</th>
              <th style="width: 75px; text-align: right;">% Fat.</th>
            </tr>
          </thead>
          <tbody>
            ${rankingProdutos.length ? rankingProdutos.map((pr, idx) => `
              <tr>
                <td class="text-mono" style="text-align: center;">${idx + 1}</td>
                <td><strong>${escAbc(pr.nome)}</strong></td>
                <td class="text-mono" style="text-align: right;">${pr.qtdPecas}</td>
                <td class="text-mono" style="text-align: right;">${pr.listaClientes.length}</td>
                <td class="text-mono" style="text-align: right; font-weight: 700;">${fmtMoeda(pr.total)}</td>
                <td class="text-mono" style="text-align: right;">${((pr.total / basePct) * 100).toFixed(1)}%</td>
              </tr>
            `).join('') : '<tr><td colspan="6" style="text-align:center;color:#64748b;">Sem produtos vendidos no período.</td></tr>'}
          </tbody>
        </table>
      </div>
    `;
    imprimirHtmlAbcLimpo(html, 'Relatorio_Curva_ABC');
  }

  function imprimirRelatorioClienteAbc(db, clienteObj, faturamentoTotal, periodoRotulo) {
    const ticketMedio = clienteObj.qtdPedidos > 0 ? clienteObj.total / clienteObj.qtdPedidos : 0;
    const pctFat = faturamentoTotal > 0 ? (clienteObj.total / faturamentoTotal) * 100 : 0;
    const html = `
      <div style="padding: 2px;">
        ${gerarCabecalhoImpressaoAbc(db, `Detalhamento de Cliente — ${clienteObj.nome}`, periodoRotulo)}
        <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 12px;">
          <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 5px; padding: 8px;">
            <div style="font-size: 9px; color: #475569; font-weight: 700;">TOTAL COMPRADO</div>
            <div class="text-mono" style="font-size: 13px; font-weight: 800;">${fmtMoeda(clienteObj.total)}</div>
          </div>
          <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 5px; padding: 8px;">
            <div style="font-size: 9px; color: #475569; font-weight: 700;">QTD. DE PEDIDOS</div>
            <div class="text-mono" style="font-size: 13px; font-weight: 800;">${clienteObj.qtdPedidos} pedidos (${clienteObj.qtdPecas} pçs)</div>
          </div>
          <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 5px; padding: 8px;">
            <div style="font-size: 9px; color: #475569; font-weight: 700;">TICKET MÉDIO</div>
            <div class="text-mono" style="font-size: 13px; font-weight: 800;">${fmtMoeda(ticketMedio)}</div>
          </div>
          <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 5px; padding: 8px;">
            <div style="font-size: 9px; color: #475569; font-weight: 700;">% DO FATURAMENTO</div>
            <div class="text-mono" style="font-size: 13px; font-weight: 800;">${pctFat.toFixed(1)}%</div>
          </div>
        </div>
        <table>
          <thead>
            <tr>
              <th style="width: 75px;">Nº Pedido</th>
              <th style="width: 85px;">Data</th>
              <th>Produtos / Peças</th>
              <th style="width: 105px; text-align: right;">Valor Total</th>
              <th style="width: 95px; text-align: center;">Status</th>
            </tr>
          </thead>
          <tbody>
            ${clienteObj.pedidos.map(ped => `
              <tr>
                <td class="text-mono"><strong>#${escAbc(ped.numero)}</strong></td>
                <td class="text-mono">${escAbc(ped.dataBr)}</td>
                <td>${escAbc(ped.resumoProdutos)} <span style="color:#475569;">(${ped.qtdPecas} pçs)</span></td>
                <td class="text-mono" style="text-align: right; font-weight: 700;">${fmtMoeda(ped.valor)}</td>
                <td style="text-align: center;">${escAbc(ped.status)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
    imprimirHtmlAbcLimpo(html, `Curva_ABC_Cliente_${clienteObj.nome}`);
  }

  function imprimirRelatorioProdutoAbc(db, produtoObj, faturamentoTotal, periodoRotulo) {
    const pctFat = faturamentoTotal > 0 ? (produtoObj.total / faturamentoTotal) * 100 : 0;
    const baseProd = produtoObj.total > 0 ? produtoObj.total : 1;
    const html = `
      <div style="padding: 2px;">
        ${gerarCabecalhoImpressaoAbc(db, `Detalhamento de Produto — ${produtoObj.nome}`, periodoRotulo)}
        <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 12px;">
          <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 5px; padding: 8px;">
            <div style="font-size: 9px; color: #475569; font-weight: 700;">FATURAMENTO TOTAL</div>
            <div class="text-mono" style="font-size: 13px; font-weight: 800;">${fmtMoeda(produtoObj.total)}</div>
          </div>
          <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 5px; padding: 8px;">
            <div style="font-size: 9px; color: #475569; font-weight: 700;">QTD. DE PEÇAS</div>
            <div class="text-mono" style="font-size: 13px; font-weight: 800;">${produtoObj.qtdPecas} peças</div>
          </div>
          <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 5px; padding: 8px;">
            <div style="font-size: 9px; color: #475569; font-weight: 700;">% DO FATURAMENTO</div>
            <div class="text-mono" style="font-size: 13px; font-weight: 800;">${pctFat.toFixed(1)}%</div>
          </div>
        </div>
        <table>
          <thead>
            <tr>
              <th>Cliente</th>
              <th>Pedidos (#)</th>
              <th style="width: 90px; text-align: right;">Qtd. de Peças</th>
              <th style="width: 110px; text-align: right;">Valor Total</th>
              <th style="width: 85px; text-align: right;">% no Produto</th>
            </tr>
          </thead>
          <tbody>
            ${produtoObj.listaClientes.map(cl => `
              <tr>
                <td><strong>${escAbc(cl.cliente)}</strong></td>
                <td class="text-mono">${escAbc(cl.pedidosTexto)}</td>
                <td class="text-mono" style="text-align: right;">${cl.qtdPecas} pçs</td>
                <td class="text-mono" style="text-align: right; font-weight: 700;">${fmtMoeda(cl.valorTotal)}</td>
                <td class="text-mono" style="text-align: right;">${((cl.valorTotal / baseProd) * 100).toFixed(1)}%</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
    imprimirHtmlAbcLimpo(html, `Curva_ABC_Produto_${produtoObj.nome}`);
  }

  function imprimirRelatorioTodosClientesAbc(db, rankingClientes, faturamentoTotal, qtdPedidosTotal, periodoRotulo) {
    if (!Array.isArray(rankingClientes) || rankingClientes.length === 0) {
      toast('Não há clientes no período selecionado para imprimir.', 'amber');
      return;
    }
    const basePct = faturamentoTotal > 0 ? faturamentoTotal : 1;
    const totalPecasGeral = rankingClientes.reduce((acc, c) => acc + (Number(c.qtdPecas) || 0), 0);

    const html = `
      <div style="padding: 2px;">
        <style>
          .abc-lote-bloco { margin-bottom: 14px; }
          .abc-lote-bloco.abc-lote-compacto { break-inside: avoid; page-break-inside: avoid; }
          .abc-bloco-header {
            background: #f1f5f9;
            border: 1px solid #94a3b8;
            border-bottom: none;
            border-radius: 4px 4px 0 0;
            padding: 6px 8px;
            display: flex;
            justify-content: space-between;
            align-items: center;
            gap: 8px;
            break-inside: avoid;
            page-break-inside: avoid;
            break-after: avoid;
            page-break-after: avoid;
          }
          .abc-lote-tabela thead { display: table-header-group; }
          .abc-lote-tabela tr { break-inside: avoid; page-break-inside: avoid; }
        </style>
        ${gerarCabecalhoImpressaoAbc(db, 'Extrato Detalhado — Curva ABC (Todos os Clientes)', periodoRotulo)}
        <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 12px;">
          <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 5px; padding: 7px 8px;">
            <div style="font-size: 9px; color: #475569; font-weight: 700;">FATURAMENTO TOTAL</div>
            <div class="text-mono" style="font-size: 12.5px; font-weight: 800;">${fmtMoeda(faturamentoTotal)}</div>
          </div>
          <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 5px; padding: 7px 8px;">
            <div style="font-size: 9px; color: #475569; font-weight: 700;">CLIENTES LISTADOS</div>
            <div class="text-mono" style="font-size: 12.5px; font-weight: 800;">${rankingClientes.length}</div>
          </div>
          <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 5px; padding: 7px 8px;">
            <div style="font-size: 9px; color: #475569; font-weight: 700;">PEDIDOS NO PERÍODO</div>
            <div class="text-mono" style="font-size: 12.5px; font-weight: 800;">${qtdPedidosTotal}</div>
          </div>
          <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 5px; padding: 7px 8px;">
            <div style="font-size: 9px; color: #475569; font-weight: 700;">TOTAL DE PEÇAS</div>
            <div class="text-mono" style="font-size: 12.5px; font-weight: 800;">${totalPecasGeral} pçs</div>
          </div>
        </div>

        ${rankingClientes.map((clienteObj, idx) => {
          const ticketMedio = clienteObj.qtdPedidos > 0 ? clienteObj.total / clienteObj.qtdPedidos : 0;
          const pctFat = (clienteObj.total / basePct) * 100;
          const classeCompacto = clienteObj.pedidos.length <= 6 ? 'abc-lote-compacto' : '';
          return `
            <div class="abc-lote-bloco ${classeCompacto}">
              <div class="abc-bloco-header">
                <div>
                  <div style="font-size: 11.5px; font-weight: 800; color: #0f172a;">
                    #${idx + 1} • ${escAbc(clienteObj.nome)}
                  </div>
                  <div style="font-size: 9.5px; color: #475569; margin-top: 1px;">
                    Pedidos: <strong>${clienteObj.qtdPedidos}</strong> (${clienteObj.qtdPecas} pçs) • Ticket Médio: <strong class="text-mono">${fmtMoeda(ticketMedio)}</strong>
                  </div>
                </div>
                <div style="text-align: right; white-space: nowrap;">
                  <div class="text-mono" style="font-size: 11.5px; font-weight: 800; color: #0f172a;">${fmtMoeda(clienteObj.total)}</div>
                  <div class="text-mono" style="font-size: 9.5px; font-weight: 700; color: #059669;">${pctFat.toFixed(1)}% do faturamento</div>
                </div>
              </div>
              <table class="abc-lote-tabela">
                <thead>
                  <tr>
                    <th style="width: 68px;">Nº Pedido</th>
                    <th style="width: 78px;">Data</th>
                    <th>Produtos / Peças</th>
                    <th style="width: 98px; text-align: right;">Valor Total</th>
                    <th style="width: 88px; text-align: center;">Status</th>
                  </tr>
                </thead>
                <tbody>
                  ${clienteObj.pedidos.map(ped => `
                    <tr>
                      <td class="text-mono"><strong>#${escAbc(ped.numero)}</strong></td>
                      <td class="text-mono">${escAbc(ped.dataBr)}</td>
                      <td>${escAbc(ped.resumoProdutos)} <span style="color:#475569;">(${ped.qtdPecas} pçs)</span></td>
                      <td class="text-mono" style="text-align: right; font-weight: 700;">${fmtMoeda(ped.valor)}</td>
                      <td style="text-align: center;">${escAbc(ped.status)}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          `;
        }).join('')}
      </div>
    `;
    imprimirHtmlAbcLimpo(html, 'Curva_ABC_Todos_Clientes_Detalhado');
  }

  function imprimirRelatorioTodosProdutosAbc(db, rankingProdutos, faturamentoTotal, qtdPedidosTotal, periodoRotulo) {
    if (!Array.isArray(rankingProdutos) || rankingProdutos.length === 0) {
      toast('Não há produtos no período selecionado para imprimir.', 'amber');
      return;
    }
    const basePct = faturamentoTotal > 0 ? faturamentoTotal : 1;
    const totalPecasGeral = rankingProdutos.reduce((acc, pr) => acc + (Number(pr.qtdPecas) || 0), 0);

    const html = `
      <div style="padding: 2px;">
        <style>
          .abc-lote-bloco { margin-bottom: 14px; }
          .abc-lote-bloco.abc-lote-compacto { break-inside: avoid; page-break-inside: avoid; }
          .abc-bloco-header {
            background: #f0fdfa;
            border: 1px solid #0d9488;
            border-bottom: none;
            border-radius: 4px 4px 0 0;
            padding: 6px 8px;
            display: flex;
            justify-content: space-between;
            align-items: center;
            gap: 8px;
            break-inside: avoid;
            page-break-inside: avoid;
            break-after: avoid;
            page-break-after: avoid;
          }
          .abc-lote-tabela thead { display: table-header-group; }
          .abc-lote-tabela tr { break-inside: avoid; page-break-inside: avoid; }
        </style>
        ${gerarCabecalhoImpressaoAbc(db, 'Extrato Detalhado — Curva ABC (Todos os Produtos)', periodoRotulo)}
        <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 12px;">
          <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 5px; padding: 7px 8px;">
            <div style="font-size: 9px; color: #475569; font-weight: 700;">FATURAMENTO TOTAL</div>
            <div class="text-mono" style="font-size: 12.5px; font-weight: 800;">${fmtMoeda(faturamentoTotal)}</div>
          </div>
          <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 5px; padding: 7px 8px;">
            <div style="font-size: 9px; color: #475569; font-weight: 700;">PRODUTOS LISTADOS</div>
            <div class="text-mono" style="font-size: 12.5px; font-weight: 800;">${rankingProdutos.length}</div>
          </div>
          <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 5px; padding: 7px 8px;">
            <div style="font-size: 9px; color: #475569; font-weight: 700;">PEDIDOS NO PERÍODO</div>
            <div class="text-mono" style="font-size: 12.5px; font-weight: 800;">${qtdPedidosTotal}</div>
          </div>
          <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 5px; padding: 7px 8px;">
            <div style="font-size: 9px; color: #475569; font-weight: 700;">QTD. TOTAL DE PEÇAS</div>
            <div class="text-mono" style="font-size: 12.5px; font-weight: 800;">${totalPecasGeral} pçs</div>
          </div>
        </div>

        ${rankingProdutos.map((produtoObj, idx) => {
          const pctFat = (produtoObj.total / basePct) * 100;
          const baseProd = produtoObj.total > 0 ? produtoObj.total : 1;
          const classeCompacto = produtoObj.listaClientes.length <= 6 ? 'abc-lote-compacto' : '';
          return `
            <div class="abc-lote-bloco ${classeCompacto}">
              <div class="abc-bloco-header">
                <div>
                  <div style="font-size: 11.5px; font-weight: 800; color: #0f172a;">
                    #${idx + 1} • ${escAbc(produtoObj.nome)}
                  </div>
                  <div style="font-size: 9.5px; color: #475569; margin-top: 1px;">
                    Qtd. de Peças: <strong>${produtoObj.qtdPecas} pçs</strong> • Clientes compradores: <strong>${produtoObj.listaClientes.length}</strong>
                  </div>
                </div>
                <div style="text-align: right; white-space: nowrap;">
                  <div class="text-mono" style="font-size: 11.5px; font-weight: 800; color: #0f172a;">${fmtMoeda(produtoObj.total)}</div>
                  <div class="text-mono" style="font-size: 9.5px; font-weight: 700; color: #0f766e;">${pctFat.toFixed(1)}% do faturamento</div>
                </div>
              </div>
              <table class="abc-lote-tabela">
                <thead>
                  <tr>
                    <th>Cliente</th>
                    <th>Pedidos (#)</th>
                    <th style="width: 88px; text-align: right;">Qtd. de Peças</th>
                    <th style="width: 105px; text-align: right;">Valor Total</th>
                    <th style="width: 82px; text-align: right;">% no Produto</th>
                  </tr>
                </thead>
                <tbody>
                  ${produtoObj.listaClientes.map(cl => `
                    <tr>
                      <td><strong>${escAbc(cl.cliente)}</strong></td>
                      <td class="text-mono">${escAbc(cl.pedidosTexto)}</td>
                      <td class="text-mono" style="text-align: right;">${cl.qtdPecas} pçs</td>
                      <td class="text-mono" style="text-align: right; font-weight: 700;">${fmtMoeda(cl.valorTotal)}</td>
                      <td class="text-mono" style="text-align: right;">${((cl.valorTotal / baseProd) * 100).toFixed(1)}%</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          `;
        }).join('')}
      </div>
    `;
    imprimirHtmlAbcLimpo(html, 'Curva_ABC_Todos_Produtos_Detalhado');
  }

  function abrirModalDetalheClienteAbc(db, clienteObj, faturamentoTotal, periodoRotulo) {
    const ERP = getERP();
    if (typeof ERP.criarModalCamada !== 'function') return;
    const ticketMedio = clienteObj.qtdPedidos > 0 ? clienteObj.total / clienteObj.qtdPedidos : 0;
    const pctFat = faturamentoTotal > 0 ? (clienteObj.total / faturamentoTotal) * 100 : 0;

    const modalEl = ERP.criarModalCamada(`
      <div class="modal-overlay active">
        <div class="modal-box" style="max-width: 860px; width: 95vw; max-height: 90vh; display: flex; flex-direction: column;">
          <div class="modal-header" style="background: #0f172a; color: #ffffff;">
            <div>
              <div class="modal-title" style="color: #ffffff;">🏆 Cliente: ${escAbc(clienteObj.nome)}</div>
              <div style="font-size: 11px; color: #cbd5e1; margin-top: 2px;">Período: ${escAbc(periodoRotulo)}</div>
            </div>
            <div style="display: flex; align-items: center; gap: 8px;">
              <button type="button" class="btn btn-primary btn-sm" id="btnImprimirModalClienteAbc">🖨️ Imprimir</button>
              <button type="button" class="modal-close" onclick="window.ERP.fecharModal()" style="color: #ffffff;">&times;</button>
            </div>
          </div>
          <div class="modal-body" style="padding: 18px; overflow-y: auto;">
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin-bottom: 16px;">
              <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px;">
                <div style="font-size: 10px; font-weight: 700; color: #64748b; text-transform: uppercase;">Total Comprado</div>
                <div class="text-mono" style="font-size: 16px; font-weight: 800; color: #0f172a; margin-top: 3px;">${fmtMoeda(clienteObj.total)}</div>
              </div>
              <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px;">
                <div style="font-size: 10px; font-weight: 700; color: #64748b; text-transform: uppercase;">Qtd. de Pedidos</div>
                <div class="text-mono" style="font-size: 16px; font-weight: 800; color: #0f172a; margin-top: 3px;">${clienteObj.qtdPedidos} <span style="font-size: 11px; color: #64748b; font-weight: 600;">(${clienteObj.qtdPecas} pçs)</span></div>
              </div>
              <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px;">
                <div style="font-size: 10px; font-weight: 700; color: #64748b; text-transform: uppercase;">Ticket Médio</div>
                <div class="text-mono" style="font-size: 16px; font-weight: 800; color: #0284c7; margin-top: 3px;">${fmtMoeda(ticketMedio)}</div>
              </div>
              <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px;">
                <div style="font-size: 10px; font-weight: 700; color: #64748b; text-transform: uppercase;">% do Faturamento</div>
                <div class="text-mono" style="font-size: 16px; font-weight: 800; color: #059669; margin-top: 3px;">${pctFat.toFixed(1)}%</div>
              </div>
            </div>

            <div class="table-wrapper" style="margin: 0; overflow-x: auto;">
              <table class="erp-table" style="width: 100% !important; min-width: 0 !important; max-width: 100% !important;">
                <thead>
                  <tr>
                    <th style="width: 90px;">Nº Pedido</th>
                    <th style="width: 100px;">Data</th>
                    <th>Produtos / Peças</th>
                    <th style="width: 120px; text-align: right;">Valor Total</th>
                    <th style="width: 115px; text-align: center;">Status</th>
                  </tr>
                </thead>
                <tbody>
                  ${clienteObj.pedidos.map(ped => `
                    <tr>
                      <td class="text-mono"><strong>#${escAbc(ped.numero)}</strong></td>
                      <td class="text-mono">${escAbc(ped.dataBr)}</td>
                      <td style="white-space: normal;">
                        <strong>${escAbc(ped.resumoProdutos)}</strong>
                        <span style="font-size: 11px; color: #64748b;"> (${ped.qtdPecas} pçs)</span>
                      </td>
                      <td class="text-mono" style="text-align: right; font-weight: 700;">${fmtMoeda(ped.valor)}</td>
                      <td style="text-align: center;">
                        <span class="status-pill ${ped.status === 'Finalizado' || ped.status === 'Entregue' ? 'status-green' : 'status-blue'}" style="font-size: 10px;">
                          ${escAbc(ped.status)}
                        </span>
                      </td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-secondary" onclick="window.ERP.fecharModal()">Fechar</button>
          </div>
        </div>
      </div>
    `);

    modalEl.querySelector('#btnImprimirModalClienteAbc')?.addEventListener('click', () => {
      imprimirRelatorioClienteAbc(db, clienteObj, faturamentoTotal, periodoRotulo);
    });
  }

  function abrirModalDetalheProdutoAbc(db, produtoObj, faturamentoTotal, periodoRotulo) {
    const ERP = getERP();
    if (typeof ERP.criarModalCamada !== 'function') return;
    const pctFat = faturamentoTotal > 0 ? (produtoObj.total / faturamentoTotal) * 100 : 0;
    const baseProd = produtoObj.total > 0 ? produtoObj.total : 1;

    const modalEl = ERP.criarModalCamada(`
      <div class="modal-overlay active">
        <div class="modal-box" style="max-width: 860px; width: 95vw; max-height: 90vh; display: flex; flex-direction: column;">
          <div class="modal-header" style="background: #0f766e; color: #ffffff;">
            <div>
              <div class="modal-title" style="color: #ffffff;">👕 Produto: ${escAbc(produtoObj.nome)}</div>
              <div style="font-size: 11px; color: #ccfbf1; margin-top: 2px;">Período: ${escAbc(periodoRotulo)}</div>
            </div>
            <div style="display: flex; align-items: center; gap: 8px;">
              <button type="button" class="btn btn-primary btn-sm" id="btnImprimirModalProdutoAbc">🖨️ Imprimir</button>
              <button type="button" class="modal-close" onclick="window.ERP.fecharModal()" style="color: #ffffff;">&times;</button>
            </div>
          </div>
          <div class="modal-body" style="padding: 18px; overflow-y: auto;">
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; margin-bottom: 16px;">
              <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px;">
                <div style="font-size: 10px; font-weight: 700; color: #64748b; text-transform: uppercase;">Faturamento Total</div>
                <div class="text-mono" style="font-size: 16px; font-weight: 800; color: #0f172a; margin-top: 3px;">${fmtMoeda(produtoObj.total)}</div>
              </div>
              <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px;">
                <div style="font-size: 10px; font-weight: 700; color: #64748b; text-transform: uppercase;">Qtd. de Peças</div>
                <div class="text-mono" style="font-size: 16px; font-weight: 800; color: #0d9488; margin-top: 3px;">${produtoObj.qtdPecas} peças</div>
              </div>
              <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px;">
                <div style="font-size: 10px; font-weight: 700; color: #64748b; text-transform: uppercase;">% do Faturamento</div>
                <div class="text-mono" style="font-size: 16px; font-weight: 800; color: #059669; margin-top: 3px;">${pctFat.toFixed(1)}%</div>
              </div>
            </div>

            <div class="table-wrapper" style="margin: 0; overflow-x: auto;">
              <table class="erp-table" style="width: 100% !important; min-width: 0 !important; max-width: 100% !important;">
                <thead>
                  <tr>
                    <th>Cliente</th>
                    <th>Pedidos (#)</th>
                    <th style="width: 110px; text-align: right;">Qtd. de Peças</th>
                    <th style="width: 120px; text-align: right;">Valor Total</th>
                    <th style="width: 105px; text-align: right;">% no Produto</th>
                  </tr>
                </thead>
                <tbody>
                  ${produtoObj.listaClientes.map(cl => `
                    <tr>
                      <td style="white-space: normal;"><strong>${escAbc(cl.cliente)}</strong></td>
                      <td class="text-mono" style="white-space: normal;">${escAbc(cl.pedidosTexto)}</td>
                      <td class="text-mono" style="text-align: right;">${cl.qtdPecas} pçs</td>
                      <td class="text-mono" style="text-align: right; font-weight: 700;">${fmtMoeda(cl.valorTotal)}</td>
                      <td class="text-mono" style="text-align: right; font-weight: 700; color: #0d9488;">${((cl.valorTotal / baseProd) * 100).toFixed(1)}%</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-secondary" onclick="window.ERP.fecharModal()">Fechar</button>
          </div>
        </div>
      </div>
    `);

    modalEl.querySelector('#btnImprimirModalProdutoAbc')?.addEventListener('click', () => {
      imprimirRelatorioProdutoAbc(db, produtoObj, faturamentoTotal, periodoRotulo);
    });
  }

  function renderSubCurvaAbc(box, db) {
    const intervalo = obterIntervaloAbc();
    const pedidosFiltrados = (db.pedidos || []).filter(p => {
      if (!p) return false;
      if (p.status === 'Cancelado' || p.status === 'Cancelada') return false;
      if (p.tipoRegistro === 'Orcamento' || p.status === 'Orcamento') return false;
      if (intervalo.inicio || intervalo.fim) {
        const dtIso = normalizarDataIsoAbc(p.dataCriacao || p.dataEntrada || p.dataPrevisaoEntrega);
        if (!dtIso) return false;
        if (intervalo.inicio && dtIso < intervalo.inicio) return false;
        if (intervalo.fim && dtIso > intervalo.fim) return false;
      }
      return true;
    });

    const mapaClientes = {};
    const mapaProdutos = {};
    let faturamentoTotal = 0;

    pedidosFiltrados.forEach(p => {
      const valPedido = Number(p.valorTotalVenda ?? p.valorTotal ?? 0) || 0;
      faturamentoTotal += valPedido;
      const cli = String(p.clienteNome || 'Consumidor').trim() || 'Consumidor';
      const qtdPedido = getQtdPecasPedido(p);
      const dtBr = formatarDataBrAbc(p.dataCriacao || p.dataEntrada || p.dataPrevisaoEntrega);
      const numPed = String(p.numero ?? p.id ?? 'S/N');

      let resumoProdutos = p.produtoNome || '';
      if (Array.isArray(p.itens) && p.itens.length > 0) {
        const nomesItens = p.itens.map(it => it?.produtoNome).filter(Boolean);
        if (nomesItens.length > 0) resumoProdutos = nomesItens.join(', ');
      }
      if (!resumoProdutos) resumoProdutos = 'Uniformes';

      if (!mapaClientes[cli]) {
        mapaClientes[cli] = { nome: cli, total: 0, qtdPedidos: 0, qtdPecas: 0, pedidos: [] };
      }
      mapaClientes[cli].total += valPedido;
      mapaClientes[cli].qtdPedidos += 1;
      mapaClientes[cli].qtdPecas += qtdPedido;
      mapaClientes[cli].pedidos.push({
        id: p.id,
        numero: numPed,
        dataIso: normalizarDataIsoAbc(p.dataCriacao || p.dataEntrada || p.dataPrevisaoEntrega),
        dataBr: dtBr,
        resumoProdutos,
        qtdPecas: qtdPedido,
        valor: valPedido,
        status: p.status || 'Em Producao'
      });

      const itensValidos = (Array.isArray(p.itens) && p.itens.length > 0)
        ? p.itens.map(it => {
            const q = Number(it?.grade?.total ?? it?.quantidade ?? 0) || 0;
            const vExpl = Number(it?.valorTotal ?? it?.precoTotal ?? it?.subtotal)
              || (Number(it?.precoUnitario ?? it?.valorUnitario ?? 0) * (q || 1))
              || 0;
            return {
              nome: String(it?.produtoNome || p.produtoNome || 'Uniformes').trim() || 'Uniformes',
              qtd: q > 0 ? q : 1,
              valBruto: vExpl
            };
          })
        : [{
            nome: String(p.produtoNome || 'Uniformes').trim() || 'Uniformes',
            qtd: qtdPedido,
            valBruto: valPedido
          }];

      const somaBrutaItens = itensValidos.reduce((s, it) => s + it.valBruto, 0);
      const somaQtdItens = itensValidos.reduce((s, it) => s + it.qtd, 0) || 1;

      itensValidos.forEach(it => {
        const valItem = somaBrutaItens > 0
          ? (it.valBruto / somaBrutaItens) * valPedido
          : (it.qtd / somaQtdItens) * valPedido;

        if (!mapaProdutos[it.nome]) {
          mapaProdutos[it.nome] = { nome: it.nome, total: 0, qtdPecas: 0, clientesMap: {} };
        }
        const prodRef = mapaProdutos[it.nome];
        prodRef.total += valItem;
        prodRef.qtdPecas += it.qtd;

        if (!prodRef.clientesMap[cli]) {
          prodRef.clientesMap[cli] = { cliente: cli, pedidosNums: [], qtdPecas: 0, valorTotal: 0 };
        }
        const clRef = prodRef.clientesMap[cli];
        const tagPed = `#${numPed}`;
        if (!clRef.pedidosNums.includes(tagPed)) clRef.pedidosNums.push(tagPed);
        clRef.qtdPecas += it.qtd;
        clRef.valorTotal += valItem;
      });
    });

    const rankingClientes = Object.values(mapaClientes).map(c => {
      c.pedidos.sort((a, b) => (Number(b.numero) || 0) - (Number(a.numero) || 0));
      return c;
    }).sort((a, b) => b.total - a.total);

    const rankingProdutos = Object.values(mapaProdutos).map(pr => {
      const listaClientes = Object.values(pr.clientesMap)
        .map(cl => ({
          cliente: cl.cliente,
          pedidosTexto: cl.pedidosNums.join(', '),
          qtdPecas: cl.qtdPecas,
          valorTotal: cl.valorTotal
        }))
        .sort((a, b) => b.valorTotal - a.valorTotal);
      return {
        nome: pr.nome,
        total: pr.total,
        qtdPecas: pr.qtdPecas,
        listaClientes
      };
    }).sort((a, b) => b.total - a.total);

    const topCli = rankingClientes.slice(0, 8);
    const topProd = rankingProdutos.slice(0, 8);
    const basePercentual = faturamentoTotal > 0 ? faturamentoTotal : 1;

    const atalhosAbc = [
      { id: 'mes_atual', label: 'Este Mês' },
      { id: 'mes_anterior', label: 'Mês Anterior' },
      { id: 'ultimos_30', label: 'Últimos 30 Dias' },
      { id: 'ano_atual', label: 'Este Ano' },
      { id: 'todos', label: 'Todo o Período' }
    ];

    box.innerHTML = `
      <div class="card" style="margin-bottom: 14px; padding: 12px 14px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;">
        <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
          <span style="font-size: 12px; font-weight: 800; color: #0f172a; margin-right: 4px;">📅 Período:</span>
          ${atalhosAbc.map(at => `
            <button type="button" class="btn btn-secondary btn-xs btn-filtro-abc-periodo" data-periodo="${at.id}" style="font-weight: 700; ${filtroPeriodoAbc === at.id ? 'background: #0284c7; color: #ffffff; border-color: #0284c7;' : ''}">
              ${at.label}
            </button>
          `).join('')}
        </div>

        <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
          <span style="font-size: 11px; color: #64748b; font-weight: 700;">De:</span>
          <input type="date" id="inpAbcDataInicio" class="form-input" style="width: 132px; font-size: 11.5px; padding: 3px 6px; height: 30px;" value="${escAbc(intervalo.inicio || filtroDataInicioAbc)}">
          <span style="font-size: 11px; color: #64748b; font-weight: 700;">Até:</span>
          <input type="date" id="inpAbcDataFim" class="form-input" style="width: 132px; font-size: 11.5px; padding: 3px 6px; height: 30px;" value="${escAbc(intervalo.fim || filtroDataFimAbc)}">
          <button type="button" class="btn btn-primary btn-xs" id="btnAbcFiltrar" style="height: 30px; padding: 3px 10px; font-weight: 700;">🔍 Filtrar</button>
          <button type="button" class="btn btn-secondary btn-xs" id="btnAbcImprimirGeral" style="height: 30px; padding: 3px 12px; font-weight: 800; color: #0f172a; border-color: #94a3b8;">🖨️ Imprimir Relatório</button>
        </div>
      </div>

      <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; font-size: 12px; color: #475569;">
        <span>Período ativo: <strong style="color: #0f172a;">${escAbc(intervalo.rotulo)}</strong></span>
        <span><strong>${pedidosFiltrados.length}</strong> pedido(s) • Faturamento total: <strong class="text-mono" style="color: #0f172a;">${fmtMoeda(faturamentoTotal)}</strong></span>
      </div>

      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 16px;">
        <div class="card" style="padding: 16px;">
          <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 12px;">
            <div>
              <h3 style="margin:0;font-size:14px;font-weight:800;">🏆 Curva ABC — Top Clientes</h3>
              <span style="font-size: 10.5px; color: #64748b;">Clique para ver pedidos</span>
            </div>
            <button type="button" class="btn btn-secondary btn-xs" id="btnAbcImprimirTodosClientes" style="font-size: 11px; font-weight: 700; padding: 4px 9px; white-space: nowrap;" title="Imprimir extrato A4 completo com todos os clientes e seus pedidos no período">
              🖨️ Imprimir Todos (Detalhado)
            </button>
          </div>
          ${topCli.map((c, i) => {
            const pct = ((c.total / basePercentual) * 100).toFixed(1);
            return `<div class="abc-item-cliente" data-cliente-idx="${i}" style="margin-bottom:8px; padding: 6px 8px; border-radius: 6px; cursor: pointer; border: 1px solid transparent; transition: background 0.15s;" onmouseover="this.style.background='#f8fafc';this.style.borderColor='#cbd5e1';" onmouseout="this.style.background='transparent';this.style.borderColor='transparent';">
              <div style="display:flex;justify-content:space-between;align-items:center;font-size:12px;margin-bottom:4px;gap:8px;">
                <span style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                  <strong>${i + 1}. ${escAbc(c.nome)}</strong>
                  <span style="font-size: 10px; font-weight: 700; color: #1d4ed8; background: #eff6ff; border: 1px solid #bfdbfe; padding: 1px 6px; border-radius: 999px;">Ver Pedidos</span>
                </span>
                <span class="text-mono" style="white-space:nowrap;"><strong>${fmtMoeda(c.total)}</strong> (${pct}%)</span>
              </div>
              <div style="height:7px;background:#e2e8f0;border-radius:99px;overflow:hidden;"><div style="width:${Math.min(100, Number(pct))}%;height:100%;background:#0f172a;"></div></div>
            </div>`;
          }).join('') || '<div style="color:#64748b;font-size:12px;">Sem dados de pedidos no período selecionado.</div>'}
        </div>

        <div class="card" style="padding: 16px;">
          <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 12px;">
            <div>
              <h3 style="margin:0;font-size:14px;font-weight:800;">👕 Curva ABC — Top Produtos</h3>
              <span style="font-size: 10.5px; color: #64748b;">Clique para ver clientes</span>
            </div>
            <button type="button" class="btn btn-secondary btn-xs" id="btnAbcImprimirTodosProdutos" style="font-size: 11px; font-weight: 700; padding: 4px 9px; white-space: nowrap;" title="Imprimir extrato A4 completo com todos os produtos e clientes compradores no período">
              🖨️ Imprimir Todos (Detalhado)
            </button>
          </div>
          ${topProd.map((pr, i) => {
            const pct = ((pr.total / basePercentual) * 100).toFixed(1);
            return `<div class="abc-item-produto" data-produto-idx="${i}" style="margin-bottom:8px; padding: 6px 8px; border-radius: 6px; cursor: pointer; border: 1px solid transparent; transition: background 0.15s;" onmouseover="this.style.background='#f0fdfa';this.style.borderColor='#99f6e4';" onmouseout="this.style.background='transparent';this.style.borderColor='transparent';">
              <div style="display:flex;justify-content:space-between;align-items:center;font-size:12px;margin-bottom:4px;gap:8px;">
                <span style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                  <strong>${i + 1}. ${escAbc(pr.nome)}</strong>
                  <span style="font-size: 10px; font-weight: 700; color: #0f766e; background: #f0fdfa; border: 1px solid #99f6e4; padding: 1px 6px; border-radius: 999px;">Ver Clientes</span>
                </span>
                <span class="text-mono" style="white-space:nowrap;"><strong>${fmtMoeda(pr.total)}</strong> (${pct}%)</span>
              </div>
              <div style="height:7px;background:#e2e8f0;border-radius:99px;overflow:hidden;"><div style="width:${Math.min(100, Number(pct))}%;height:100%;background:#0d9488;"></div></div>
            </div>`;
          }).join('') || '<div style="color:#64748b;font-size:12px;">Sem dados de produtos no período selecionado.</div>'}
        </div>
      </div>
    `;

    box.querySelectorAll('.btn-filtro-abc-periodo').forEach(btn => {
      btn.addEventListener('click', () => {
        filtroPeriodoAbc = btn.getAttribute('data-periodo') || 'todos';
        if (filtroPeriodoAbc !== 'custom') {
          filtroDataInicioAbc = '';
          filtroDataFimAbc = '';
        }
        renderSubCurvaAbc(box, db);
      });
    });

    box.querySelector('#btnAbcFiltrar')?.addEventListener('click', () => {
      filtroDataInicioAbc = box.querySelector('#inpAbcDataInicio')?.value || '';
      filtroDataFimAbc = box.querySelector('#inpAbcDataFim')?.value || '';
      filtroPeriodoAbc = (filtroDataInicioAbc || filtroDataFimAbc) ? 'custom' : 'todos';
      renderSubCurvaAbc(box, db);
    });

    box.querySelector('#btnAbcImprimirGeral')?.addEventListener('click', () => {
      imprimirRelatorioAbcGeral(db, intervalo.rotulo, faturamentoTotal, pedidosFiltrados.length, rankingClientes, rankingProdutos);
    });

    box.querySelector('#btnAbcImprimirTodosClientes')?.addEventListener('click', () => {
      imprimirRelatorioTodosClientesAbc(db, rankingClientes, faturamentoTotal, pedidosFiltrados.length, intervalo.rotulo);
    });

    box.querySelector('#btnAbcImprimirTodosProdutos')?.addEventListener('click', () => {
      imprimirRelatorioTodosProdutosAbc(db, rankingProdutos, faturamentoTotal, pedidosFiltrados.length, intervalo.rotulo);
    });

    box.querySelectorAll('.abc-item-cliente').forEach(el => {
      el.addEventListener('click', () => {
        const idx = Number(el.getAttribute('data-cliente-idx'));
        const cliObj = topCli[idx];
        if (cliObj) abrirModalDetalheClienteAbc(db, cliObj, faturamentoTotal, intervalo.rotulo);
      });
    });

    box.querySelectorAll('.abc-item-produto').forEach(el => {
      el.addEventListener('click', () => {
        const idx = Number(el.getAttribute('data-produto-idx'));
        const prodObj = topProd[idx];
        if (prodObj) abrirModalDetalheProdutoAbc(db, prodObj, faturamentoTotal, intervalo.rotulo);
      });
    });
  }

  function renderSubAuditoria(box, db) {
    const logs = db.auditLogs || [];
    box.innerHTML = `
      <div class="card" style="padding: 0; overflow: hidden;">
        <div style="padding: 14px 16px; border-bottom: 1px solid var(--border-medium); font-weight: 800; font-size: 13px;">
          🛡️ Log de Auditoria ("Quem alterou o quê?") — Últimos ${logs.length} registros
        </div>
        <div class="table-wrapper" style="margin: 0; max-height: 440px; overflow-y: auto;">
          <table class="erp-table">
            <thead><tr><th>Data/Hora</th><th>Usuário</th><th>Módulo</th><th>Ação</th><th>Detalhes</th></tr></thead>
            <tbody>
              ${logs.length === 0 ? '<tr><td colspan="5" style="text-align:center;padding:28px;color:#64748b;">Nenhuma alteração auditada registrada ainda nesta sessão.</td></tr>' : logs.map(l => `
                <tr>
                  <td class="text-mono" style="font-size:11px;">${new Date(l.dataIso).toLocaleString('pt-BR')}</td>
                  <td><strong>${l.usuario}</strong> <span style="font-size:10px;color:#64748b;">(${l.perfil})</span></td>
                  <td><span style="background:#f1f5f9;padding:2px 6px;border-radius:4px;font-size:11px;font-weight:700;">${l.modulo}</span></td>
                  <td><strong>${l.acao}</strong></td>
                  <td style="font-size:12px;color:#475569;">${l.detalhe}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  // ============================================================================
  // 7. CHECKLIST DE ONBOARDING ("Primeiros Passos" na Abertura)
  // ============================================================================
  function renderizarChecklistOnboarding() {
    const db = getDb();
    if (!db || localStorage.getItem('TEXFY_HIDE_ONBOARDING') === '1') return;
    const contentArea = document.getElementById('contentArea');
    if (!contentArea || document.getElementById('texfyOnboardingCard')) return;

    const cnpjOk = Boolean(db.empresa?.cnpj && String(db.empresa.cnpj).replace(/\D/g, '').length >= 11);
    const certOk = Boolean(db.configFiscal?.certificadoA1?.instalado);
    const prodOk = Array.isArray(db.produtos) ? db.produtos.length > 0 : (Array.isArray(db.estoque) && db.estoque.length > 0);
    const pedOk = Array.isArray(db.pedidos) && db.pedidos.length > 0;
    const passos = [
      { ok: cnpjOk, label: '1. Dados & CNPJ da Confecção', aba: 'empresa' },
      { ok: certOk, label: '2. Certificado A1 (NF-e)', aba: 'nfe' },
      { ok: prodOk, label: '3. Produtos / Estoque', aba: 'produtos' },
      { ok: pedOk, label: '4. Primeiro Pedido', aba: 'pedidos' }
    ];
    const concluidos = passos.filter(p => p.ok).length;
    const pct = Math.round((concluidos / passos.length) * 100);

    const card = document.createElement('div');
    card.id = 'texfyOnboardingCard';
    card.className = 'card';
    card.style.cssText = 'padding: 14px 16px; margin-bottom: 16px; border: 1px solid #bae6fd; background: linear-gradient(90deg, #f0f9ff 0%, #ffffff 100%);';
    card.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:10px;">
        <div>
          <strong style="font-size:13px;color:#0369a1;">🚀 Primeiros Passos da Sua Confecção (${pct}% concluído)</strong>
          <div style="font-size:11.5px;color:#475569;">Complete os 4 passos para operar pedidos, facções, etiquetas e NF-e sem atrito.</div>
        </div>
        <button type="button" id="btnFecharOnboarding" style="background:transparent;border:none;color:#64748b;cursor:pointer;font-size:12px;">Ocultar &times;</button>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:8px;">
        ${passos.map(ps => `
          <button type="button" onclick="window.ERP.navegarPara('${ps.aba}')" style="text-align:left;padding:8px 10px;border-radius:6px;border:1px solid ${ps.ok ? '#86efac' : '#cbd5e1'};background:${ps.ok ? '#f0fdf4' : '#ffffff'};cursor:pointer;font-size:11.5px;font-weight:700;color:${ps.ok ? '#166534' : '#0f172a'};">
            ${ps.ok ? '✅' : '⬜'} ${ps.label}
          </button>
        `).join('')}
      </div>
    `;
    contentArea.prepend(card);
    card.querySelector('#btnFecharOnboarding')?.addEventListener('click', () => {
      localStorage.setItem('TEXFY_HIDE_ONBOARDING', '1');
      card.remove();
    });
  }

  window.ERP = Object.assign(window.ERP || {}, {
    renderizarFaccoesMrp,
    renderizarGestaoContador,
    abrirModalConferirRetornoFaccao,
    imprimirRomaneioFaccao,
    registrarAuditoria,
    renderizarChecklistOnboarding
  });
})();

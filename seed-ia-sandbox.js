/**
 * TEXFY ERP TÊXTIL - MODO SANDBOX IA (EXCLUSIVO LOCALHOST:8081)
 * Popula o ERP localmente com dados fictícios realistas para testes do Assistente de IA.
 * TRAVA DE SEGURANÇA: Só executa em http://localhost:8081. Em qualquer outro host/porta, não faz nada.
 */
(function () {
  'use strict';

  if (
    typeof window === 'undefined' ||
    !window.location ||
    window.location.hostname !== 'localhost' ||
    window.location.port !== '8081'
  ) {
    return;
  }

  const SANDBOX_FLAG_KEY = 'TEXFY_SANDBOX_IA_ATIVO';

  function isoDiasRelativos(dias) {
    const d = new Date();
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() + dias);
    return d.toISOString().split('T')[0];
  }

  function arredondar2(val) {
    return Math.round((Number(val) || 0) * 100) / 100;
  }

  function obterChaveStorageAtiva() {
    if (window.ERP_CLOUD && typeof window.ERP_CLOUD.obterTenantId === 'function') {
      const tid = window.ERP_CLOUD.obterTenantId();
      if (tid) return `texfy_erp_tenant_${tid}`;
    }
    return 'texfy_erp_prod_v8';
  }

  function gerarClientesFicticios() {
    const lista = [
      { id: 'CLI-201', nomeFantasia: 'Construtora Rocha Forte', razaoSocial: 'Construtora Rocha Forte Engenharia Ltda', cnpj: '14.892.310/0001-42', telefone: '(41) 99812-3401', cidade: 'Curitiba', uf: 'PR', ramo: 'Construção Civil', contato: 'Carlos Eduardo Rocha' },
      { id: 'CLI-202', nomeFantasia: 'Clínica Vida Plena', razaoSocial: 'Clínica Médica Vida Plena S/S Ltda', cnpj: '22.415.670/0001-18', telefone: '(43) 99934-1120', cidade: 'Londrina', uf: 'PR', ramo: 'Saúde & Medicina', contato: 'Dra. Mariana Albuquerque' },
      { id: 'CLI-203', nomeFantasia: 'Auto Center Paraná', razaoSocial: 'Auto Center Paraná Peças e Serviços Ltda', cnpj: '31.740.522/0001-85', telefone: '(44) 99745-8821', cidade: 'Maringá', uf: 'PR', ramo: 'Automotivo', contato: 'Marcos Vinícius Lima' },
      { id: 'CLI-204', nomeFantasia: 'Restaurante Sabor da Serra', razaoSocial: 'Sabor da Serra Gastronomia Ltda', cnpj: '09.612.488/0001-03', telefone: '(54) 99610-4577', cidade: 'Gramado', uf: 'RS', ramo: 'Gastronomia', contato: 'Chef Helena Bastos' },
      { id: 'CLI-205', nomeFantasia: 'Colégio Horizonte', razaoSocial: 'Instituto Educacional Horizonte Ltda', cnpj: '18.230.941/0001-60', telefone: '(47) 99122-7740', cidade: 'Joinville', uf: 'SC', ramo: 'Educação', contato: 'Prof. Ricardo Nogueira' },
      { id: 'CLI-206', nomeFantasia: 'Transportadora Via Sul', razaoSocial: 'Via Sul Logística e Cargas Ltda', cnpj: '27.554.119/0001-91', telefone: '(47) 99201-3390', cidade: 'Itajaí', uf: 'SC', ramo: 'Logística & Transporte', contato: 'Fernando Cardoso' },
      { id: 'CLI-207', nomeFantasia: 'Academia Movimento Total', razaoSocial: 'Movimento Total Fitness Ltda', cnpj: '38.119.804/0001-27', telefone: '(47) 99655-0192', cidade: 'Blumenau', uf: 'SC', ramo: 'Esportes & Fitness', contato: 'Juliana Silveira' },
      { id: 'CLI-208', nomeFantasia: 'Supermercado Bom Preço', razaoSocial: 'Comercial de Alimentos Bom Preço Ltda', cnpj: '11.402.789/0001-54', telefone: '(45) 99880-6612', cidade: 'Cascavel', uf: 'PR', ramo: 'Varejo Alimentício', contato: 'Roberto Almeida' },
      { id: 'CLI-209', nomeFantasia: 'Metalúrgica Aço Forte', razaoSocial: 'Indústria Metalúrgica Aço Forte S.A.', cnpj: '05.983.214/0001-79', telefone: '(54) 99918-2204', cidade: 'Caxias do Sul', uf: 'RS', ramo: 'Indústria Pesada', contato: 'Eng. Paulo Henrique' },
      { id: 'CLI-210', nomeFantasia: 'Hotel Mirante do Vale', razaoSocial: 'Hotelaria Mirante do Vale Ltda', cnpj: '41.320.655/0001-12', telefone: '(48) 99147-5530', cidade: 'Florianópolis', uf: 'SC', ramo: 'Hotelaria & Turismo', contato: 'Camila Duarte' },
      { id: 'CLI-211', nomeFantasia: 'Farmácia Saúde Popular', razaoSocial: 'Drogaria Saúde Popular Ltda', cnpj: '19.874.330/0001-36', telefone: '(42) 99831-9045', cidade: 'Ponta Grossa', uf: 'PR', ramo: 'Farmácia', contato: 'Luciana Teixeira' },
      { id: 'CLI-212', nomeFantasia: 'Café & Padaria Tradição', razaoSocial: 'Panificadora Tradição do Sul Ltda', cnpj: '29.661.402/0001-08', telefone: '(49) 99904-1782', cidade: 'Chapecó', uf: 'SC', ramo: 'Alimentação', contato: 'André Ferreira' }
    ];

    return lista.map((c, idx) => ({
      id: c.id,
      razaoSocial: c.razaoSocial,
      nomeFantasia: c.nomeFantasia,
      nome: c.nomeFantasia,
      cnpj: c.cnpj,
      ie: 'Isento',
      contatoNome: c.contato,
      cargoContato: 'Comprador',
      telefone: c.telefone,
      email: `compras@${c.nomeFantasia.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 14)}.com.br`,
      endereco: `Av. Comercial Principal, ${120 + idx * 45}`,
      bairro: 'Centro',
      cidade: c.cidade,
      uf: c.uf,
      cep: `${80000 + idx * 1110}-000`,
      ramoAtividade: c.ramo,
      tipoPessoa: 'PJ',
      totalPedidosFeitos: 2 + (idx % 3),
      faturamentoAcumulado: 0,
      dataUltimaCompra: isoDiasRelativos(-(idx * 3 + 2)),
      intervaloRecompraMeses: 6,
      precisaRecompraAlerta: false,
      ocultarFantasiaDanfe: false
    }));
  }

  function gerarEstoqueFicticio() {
    // 12 tecidos/insumos, sendo 4 com saldoAtual < estoqueMinimo
    return [
      { id: 'EST-201', codigo: 'MAL-PIQ-MAR', descricao: 'Malha Piquet PA Azul Marinho', categoria: 'Malhas e Tecidos', unidade: 'kg', saldoAtual: 14, estoqueMinimo: 50, custoMedioUnitario: 48.50, fornecedorUltimo: 'Malharia Têxtil Sul' }, // CRÍTICO 1
      { id: 'EST-202', codigo: 'MAL-PIQ-BRA', descricao: 'Malha Piquet PA Branco Alvejado', categoria: 'Malhas e Tecidos', unidade: 'kg', saldoAtual: 85, estoqueMinimo: 40, custoMedioUnitario: 46.00, fornecedorUltimo: 'Malharia Têxtil Sul' },
      { id: 'EST-203', codigo: 'MAL-PV-PRE', descricao: 'Malha Poliviscose PV Preto Reativo', categoria: 'Malhas e Tecidos', unidade: 'kg', saldoAtual: 112, estoqueMinimo: 45, custoMedioUnitario: 41.80, fornecedorUltimo: 'Fiação Vale do Itajaí' },
      { id: 'EST-204', codigo: 'MAL-PV-CIN', descricao: 'Malha Poliviscose PV Cinza Mescla', categoria: 'Malhas e Tecidos', unidade: 'kg', saldoAtual: 9, estoqueMinimo: 35, custoMedioUnitario: 42.50, fornecedorUltimo: 'Fiação Vale do Itajaí' }, // CRÍTICO 2
      { id: 'EST-205', codigo: 'MAL-DRY-ROY', descricao: 'Malha Dry Fit Poliéster Azul Royal', categoria: 'Malhas e Tecidos', unidade: 'kg', saldoAtual: 68, estoqueMinimo: 30, custoMedioUnitario: 38.00, fornecedorUltimo: 'Tecelagem Paulista' },
      { id: 'EST-206', codigo: 'TEC-BRIM-CHU', descricao: 'Tecido Brim Pesado 100% Algodão Chumbo', categoria: 'Malhas e Tecidos', unidade: 'm', saldoAtual: 22, estoqueMinimo: 80, custoMedioUnitario: 23.40, fornecedorUltimo: 'Santista Têxtil' }, // CRÍTICO 3
      { id: 'EST-207', codigo: 'TEC-OXF-BRA', descricao: 'Tecido Oxford Branco 100% Poliéster', categoria: 'Malhas e Tecidos', unidade: 'm', saldoAtual: 140, estoqueMinimo: 50, custoMedioUnitario: 14.90, fornecedorUltimo: 'Tecidos Aliança' },
      { id: 'EST-208', codigo: 'AVI-GOLA-MAR', descricao: 'Gola Polo Retilínea Azul Marinho c/ Friso', categoria: 'Aviamentos', unidade: 'un', saldoAtual: 320, estoqueMinimo: 100, custoMedioUnitario: 3.40, fornecedorUltimo: 'Golas & Punhos BR' },
      { id: 'EST-209', codigo: 'DTF-FILME-58', descricao: 'Filme DTF Rolo 58cm x 100m Hot Peel', categoria: 'Insumos DTF', unidade: 'm', saldoAtual: 75, estoqueMinimo: 25, custoMedioUnitario: 12.50, fornecedorUltimo: 'DTF Pro Suprimentos' },
      { id: 'EST-210', codigo: 'DTF-POLIAM-1KG', descricao: 'Poliamida Termofusível Branca DTF', categoria: 'Insumos DTF', unidade: 'kg', saldoAtual: 1.5, estoqueMinimo: 5, custoMedioUnitario: 96.00, fornecedorUltimo: 'DTF Pro Suprimentos' }, // CRÍTICO 4
      { id: 'EST-211', codigo: 'AVI-REFLET-50', descricao: 'Faixa Refletiva Termocolante 50mm', categoria: 'Aviamentos', unidade: 'm', saldoAtual: 95, estoqueMinimo: 30, custoMedioUnitario: 5.80, fornecedorUltimo: 'Segurança & Fitas Ltda' },
      { id: 'EST-212', codigo: 'LINHA-120-MAR', descricao: 'Cone Linha Reta 120 10.000m Azul Marinho', categoria: 'Aviamentos', unidade: 'un', saldoAtual: 18, estoqueMinimo: 6, custoMedioUnitario: 18.50, fornecedorUltimo: 'Fios & Linhas Brasil' }
    ];
  }

  function gerarPedidosEOrdens(clientes) {
    const modelos = [
      {
        produtoId: 'PROD-001',
        produtoNome: 'Camisa Polo Piquet',
        tipoMalhaPadrao: 'Piquet PA (50% Algodão / 50% Poliéster)',
        cor: 'Azul Marinho',
        corHex: '#1e3a8a',
        unidadeTecido: 'kg',
        consumo: 0.28,
        custoTecidoKg: 48.50,
        custoAviamento: 5.25,
        custoCostura: 7.50,
        custoEstampa: 4.50,
        tecnica: 'Bordado',
        precoBase: 58.00
      },
      {
        produtoId: 'PROD-005',
        produtoNome: 'Camiseta Malha PV',
        tipoMalhaPadrao: 'Malha PV 67% Poliéster / 33% Viscose',
        cor: 'Preto Reativo',
        corHex: '#0f172a',
        unidadeTecido: 'kg',
        consumo: 0.23,
        custoTecidoKg: 41.80,
        custoAviamento: 1.70,
        custoCostura: 5.50,
        custoEstampa: 5.20,
        tecnica: 'DTF',
        precoBase: 39.90
      },
      {
        produtoId: 'PROD-018',
        produtoNome: 'Dry Fit Esportiva',
        tipoMalhaPadrao: 'Malha Dry Fit Poliéster 130g',
        cor: 'Azul Royal',
        corHex: '#1d4ed8',
        unidadeTecido: 'kg',
        consumo: 0.19,
        custoTecidoKg: 38.00,
        custoAviamento: 1.10,
        custoCostura: 5.50,
        custoEstampa: 6.00,
        tecnica: 'Sublimação',
        precoBase: 42.00
      },
      {
        produtoId: 'PROD-015',
        produtoNome: 'Jaleco Oxford',
        tipoMalhaPadrao: 'Tecido Oxford 100% Poliéster',
        cor: 'Branco Neve',
        corHex: '#ffffff',
        unidadeTecido: 'metro',
        consumo: 1.80,
        custoTecidoKg: 14.90,
        custoAviamento: 2.05,
        custoCostura: 14.00,
        custoEstampa: 4.80,
        tecnica: 'Bordado',
        precoBase: 94.00
      },
      {
        produtoId: 'PROD-010',
        produtoNome: 'Calça Brim',
        tipoMalhaPadrao: 'Tecido Brim Pesado 100% Algodão',
        cor: 'Cinza Chumbo',
        corHex: '#475569',
        unidadeTecido: 'metro',
        consumo: 1.40,
        custoTecidoKg: 23.40,
        custoAviamento: 4.70,
        custoCostura: 12.00,
        custoEstampa: 0.00,
        tecnica: 'Bordado',
        precoBase: 88.00
      }
    ];

    const gradesPreset = [
      { pp: 2, p: 6, m: 12, g: 12, gg: 6, xg: 2, total: 40 },
      { pp: 0, p: 5, m: 15, g: 18, gg: 8, xg: 4, total: 50 },
      { pp: 4, p: 10, m: 20, g: 16, gg: 8, xg: 2, total: 60 },
      { pp: 0, p: 4, m: 10, g: 10, gg: 4, xg: 2, total: 30 },
      { pp: 5, p: 15, m: 30, g: 30, gg: 15, xg: 5, total: 100 },
      { pp: 0, p: 8, m: 22, g: 24, gg: 12, xg: 4, total: 70 },
      { pp: 2, p: 8, m: 15, g: 15, gg: 7, xg: 3, total: 50 },
      { pp: 0, p: 3, m: 8, g: 8, gg: 4, xg: 2, total: 25 }
    ];

    // 28 pedidos: distribuição exata de etapas, prazos e pagamentos
    // Prazos: 5 atrasados (<0), 6 próximos 5 dias (1..5), 14 em 15..30 dias, 3 entregues (-2..-6)
    const specs = [
      // 3 Quarentena
      { num: 201, status: 'Quarentena', etapa: 'Aguardando Aprovação Técnica', diasPrazo: 18, pag: 'sinal50', margemBaixa: false },
      { num: 202, status: 'Quarentena', etapa: 'Aguardando Aprovação Técnica', diasPrazo: 22, pag: 'pendente', margemBaixa: true }, // Margem baixa 1
      { num: 203, status: 'Quarentena', etapa: 'Aguardando Aprovação Técnica', diasPrazo: 4, pag: 'sinal50', margemBaixa: false },
      // 4 Corte
      { num: 204, status: 'Em Producao', etapa: 'Corte', diasPrazo: -3, pag: 'sinal50', margemBaixa: false }, // Atrasado 1
      { num: 205, status: 'Em Producao', etapa: 'Corte', diasPrazo: 2, pag: 'quitado', margemBaixa: false }, // Próx 5d
      { num: 206, status: 'Em Producao', etapa: 'Corte', diasPrazo: 16, pag: 'pendente', margemBaixa: false },
      { num: 207, status: 'Em Producao', etapa: 'Corte', diasPrazo: 25, pag: 'sinal50', margemBaixa: true }, // Margem baixa 2
      // 4 Estamparia / DTF
      { num: 208, status: 'Em Producao', etapa: 'Estamparia / DTF', diasPrazo: -6, pag: 'quitado', margemBaixa: false }, // Atrasado 2
      { num: 209, status: 'Em Producao', etapa: 'Estamparia / DTF', diasPrazo: 3, pag: 'sinal50', margemBaixa: false }, // Próx 5d
      { num: 210, status: 'Em Producao', etapa: 'Estamparia / DTF', diasPrazo: 19, pag: 'pendente', margemBaixa: false },
      { num: 211, status: 'Em Producao', etapa: 'Estamparia / DTF', diasPrazo: 27, pag: 'sinal50', margemBaixa: false },
      // 3 Bordado
      { num: 212, status: 'Em Producao', etapa: 'Bordado', diasPrazo: -2, pag: 'sinal50', margemBaixa: false }, // Atrasado 3
      { num: 213, status: 'Em Producao', etapa: 'Bordado', diasPrazo: 5, pag: 'quitado', margemBaixa: false }, // Próx 5d
      { num: 214, status: 'Em Producao', etapa: 'Bordado', diasPrazo: 21, pag: 'pendente', margemBaixa: false },
      // 5 Costura
      { num: 215, status: 'Em Producao', etapa: 'Costura', diasPrazo: -9, pag: 'sinal50', margemBaixa: false }, // Atrasado 4
      { num: 216, status: 'Em Producao', etapa: 'Costura', diasPrazo: 1, pag: 'pendente', margemBaixa: true }, // Próx 5d + Margem baixa 3
      { num: 217, status: 'Em Producao', etapa: 'Costura', diasPrazo: 15, pag: 'quitado', margemBaixa: false },
      { num: 218, status: 'Em Producao', etapa: 'Costura', diasPrazo: 24, pag: 'sinal50', margemBaixa: false },
      { num: 219, status: 'Em Producao', etapa: 'Costura', diasPrazo: 29, pag: 'sinal50', margemBaixa: false },
      // 3 Acabamento
      { num: 220, status: 'Em Producao', etapa: 'Acabamento', diasPrazo: -1, pag: 'quitado', margemBaixa: false }, // Atrasado 5
      { num: 221, status: 'Em Producao', etapa: 'Acabamento', diasPrazo: 2, pag: 'sinal50', margemBaixa: false }, // Próx 5d
      { num: 222, status: 'Em Producao', etapa: 'Acabamento', diasPrazo: 17, pag: 'sinal50', margemBaixa: false },
      // 3 Pronto / Expedição
      { num: 223, status: 'Em Producao', etapa: 'Expedicao', diasPrazo: 4, pag: 'quitado', margemBaixa: false }, // Próx 5d (6º)
      { num: 224, status: 'Em Producao', etapa: 'Expedicao', diasPrazo: 20, pag: 'sinal50', margemBaixa: false },
      { num: 225, status: 'Em Producao', etapa: 'Expedicao', diasPrazo: 28, pag: 'pendente', margemBaixa: false },
      // 3 Entregues
      { num: 226, status: 'Finalizado', etapa: 'Entregue ao Cliente', diasPrazo: -4, pag: 'quitado', margemBaixa: false },
      { num: 227, status: 'Finalizado', etapa: 'Entregue ao Cliente', diasPrazo: -11, pag: 'quitado', margemBaixa: false },
      { num: 228, status: 'Finalizado', etapa: 'Entregue ao Cliente', diasPrazo: -16, pag: 'quitado', margemBaixa: false }
    ];

    const pedidos = [];
    const ordensServico = [];

    specs.forEach((sp, i) => {
      const cli = clientes[i % clientes.length];
      const mod = modelos[i % modelos.length];
      const grade = Object.assign({}, gradesPreset[i % gradesPreset.length]);
      const qtd = grade.total;

      const custoTecidoUnit = mod.custoTecidoKg * mod.consumo * 1.08;
      const custoUnitProd = arredondar2(custoTecidoUnit + mod.custoAviamento + mod.custoCostura + mod.custoEstampa);
      // Se margemBaixa, força preço para margem líquida ~9% a 13% (abaixo de 15%)
      const fatorMargemBaixa = [1.10, 1.13, 1.15][i % 3];
      const precoUnit = sp.margemBaixa
        ? arredondar2(custoUnitProd * fatorMargemBaixa)
        : mod.precoBase;

      const valorTotalVenda = arredondar2(precoUnit * qtd);
      const custoTotalEstimado = arredondar2(custoUnitProd * qtd);
      const lucroLiquido = arredondar2(valorTotalVenda - custoTotalEstimado);
      const margemReal = valorTotalVenda > 0 ? arredondar2((lucroLiquido / valorTotalVenda) * 100) : 0;

      cli.faturamentoAcumulado = arredondar2((cli.faturamentoAcumulado || 0) + valorTotalVenda);

      let valorSinalPago = 0;
      let saldoPendente = valorTotalVenda;
      let condicaoPagamento = '100% na Entrega (Boleto 15d)';
      const historicoPagamentos = [];
      const dataCriacao = isoDiasRelativos(-(18 - (i % 10)));

      if (sp.pag === 'quitado') {
        valorSinalPago = valorTotalVenda;
        saldoPendente = 0;
        condicaoPagamento = '100% Quitado (PIX)';
        historicoPagamentos.push({
          id: `PAG-${sp.num}-1`,
          data: dataCriacao,
          descricao: 'Quitação Integral na Entrada',
          formaPagamento: 'PIX',
          valor: valorSinalPago,
          saldoRestante: 0
        });
      } else if (sp.pag === 'sinal50') {
        valorSinalPago = arredondar2(valorTotalVenda * 0.5);
        saldoPendente = arredondar2(valorTotalVenda - valorSinalPago);
        condicaoPagamento = '50% Entrada + 50% na Entrega';
        historicoPagamentos.push({
          id: `PAG-${sp.num}-1`,
          data: dataCriacao,
          descricao: 'Entrada / Sinal Inicial (50%)',
          formaPagamento: 'PIX',
          valor: valorSinalPago,
          saldoRestante: saldoPendente
        });
      }

      const siglaCli = cli.nomeFantasia.split(' ')[0].toUpperCase().slice(0, 6);
      const mockupUrl = (window.ERP_MOCKUPS && typeof window.ERP_MOCKUPS.gerarMockupSvg === 'function')
        ? window.ERP_MOCKUPS.gerarMockupSvg(mod.produtoNome, mod.corHex, '#ffffff', siglaCli)
        : '';

      const itemObj = {
        id: `ITEM-${sp.num}-1`,
        produtoId: mod.produtoId,
        produtoNome: mod.produtoNome,
        tipoMalhaPadrao: mod.tipoMalhaPadrao,
        corTecido: mod.cor,
        corPrincipal: mod.cor,
        observacoesCoresDetalhes: '',
        grade: Object.assign({}, grade),
        aplicacoes: [{
          id: `APP-${sp.num}-1`,
          local: 'Peito Frente (Logo Esquerdo)',
          tecnica: mod.tecnica,
          custoUnitario: mod.custoEstampa
        }],
        unidadeTecido: mod.unidadeTecido,
        consumoTotalTecido: arredondar2(mod.consumo * qtd * 1.08),
        consumoUnitarioPonderado: mod.consumo,
        custoTecidoKg: mod.custoTecidoKg,
        consumoTecido: mod.consumo,
        margemErroTecido: 8.0,
        custoAviamento: mod.custoAviamento,
        custoEstampaTotal: mod.custoEstampa,
        custoCostura: mod.custoCostura,
        precoVendaUnitario: precoUnit,
        precosPorTamanho: {},
        margemDesejada: sp.margemBaixa ? 12 : 30,
        aliquotaImposto: 6.5,
        mockupUrl: mockupUrl,
        mockupUploadPersonalizado: false,
        custoUnitarioProducao: custoUnitProd,
        valorTotalVenda: valorTotalVenda,
        custoTotalProducao: custoTotalEstimado,
        lucroTotal: lucroLiquido,
        margemReal: margemReal
      };

      const dataPrevEntrega = isoDiasRelativos(sp.diasPrazo);
      const dataMetaInterna = isoDiasRelativos(sp.diasPrazo - 3);
      const isFinalizado = sp.status === 'Finalizado';

      const pedido = {
        id: `PED-${sp.num}`,
        numero: sp.num,
        ultimaModificacaoMs: Date.now() - (i * 60000),
        tipoRegistro: 'Pedido',
        dataCriacao: dataCriacao,
        dataConclusao: isFinalizado ? dataPrevEntrega : undefined,
        clienteId: cli.id,
        clienteNome: cli.nomeFantasia,
        clienteTelefone: cli.telefone,
        status: sp.status,
        etapaProducao: sp.etapa,
        quarentenaAprovada: sp.status !== 'Quarentena',
        envioStatus: isFinalizado ? 'Entregue' : (sp.etapa === 'Expedicao' ? 'Aguardando Envio' : undefined),
        itens: [itemObj],
        produtoId: mod.produtoId,
        produtoNome: mod.produtoNome,
        corTecido: mod.cor,
        observacoesCoresDetalhes: '',
        tecidoEspecificacao: mod.tipoMalhaPadrao,
        tipoPersonalizacao: `Peito Frente (${mod.tecnica})`,
        costureiraId: 'COST-LOCAL',
        costureiraNome: i % 2 === 0 ? 'Facção Ponto Fino' : 'Oficina Interna Texfy',
        mockupUrl: mockupUrl,
        artesAnexadas: [],
        grade: grade,
        tipoPedidoModalidade: 'padrao',
        jogadores: [],
        precoUnitarioVenda: precoUnit,
        valorBrutoVenda: valorTotalVenda,
        desconto: 0,
        valorDesconto: 0,
        valorTotalVenda: valorTotalVenda,
        custoTotalEstimado: custoTotalEstimado,
        custoTecidoTotal: arredondar2(custoTecidoUnit * qtd),
        custoCosturaTotal: arredondar2(mod.custoCostura * qtd),
        custoAviamentoTotal: arredondar2(mod.custoAviamento * qtd),
        custoEstampaTotal: arredondar2(mod.custoEstampa * qtd),
        custoCostura: mod.custoCostura,
        consumoTecido: mod.consumo,
        lucroLiquidoEstimado: lucroLiquido,
        margemLucroPercentual: margemReal,
        condicaoPagamento: condicaoPagamento,
        sinalPago: valorSinalPago > 0,
        valorSinalPago: valorSinalPago,
        saldoPendente: saldoPendente,
        historicoPagamentos: historicoPagamentos,
        dataPrevisaoEntrega: dataPrevEntrega,
        dataMetaInterna: dataMetaInterna,
        prazoPedidoDias: 15,
        prazoInternoDias: 12,
        dtfLarguraRolo: 58,
        notaFiscalEmitida: isFinalizado,
        vendedorResponsavel: i % 2 === 0 ? 'Ana Comercial' : 'Lucas Vendas'
      };

      pedidos.push(pedido);

      if (sp.status !== 'Quarentena') {
        ordensServico.push({
          id: `OS-${sp.num}`,
          pedidoId: pedido.id,
          pedidoNumero: pedido.numero,
          clienteNome: pedido.clienteNome,
          produtoNome: pedido.produtoNome,
          corTecido: pedido.corTecido,
          tecido: mod.tipoMalhaPadrao,
          personalizacao: mod.tecnica,
          grade: Object.assign({}, grade),
          quantidadeTotal: qtd,
          etapaAtual: sp.etapa,
          status: isFinalizado ? 'Concluída' : 'Em Andamento',
          dataPrevisaoEntrega: dataPrevEntrega,
          ultimaModificacaoMs: pedido.ultimaModificacaoMs
        });
      }
    });

    return { pedidos, ordensServico };
  }

  function gerarFinanceiroFicticio() {
    // 15 lançamentos financeiros variados (fornecedores de malha, costura terceirizada, frete, vendas)
    const lancamentosFinanceiros = [
      { id: 'LAN-201', data: isoDiasRelativos(-14), tipo: 'Saida', status: 'Pago', descricao: 'Compra Malha Piquet PA - Malharia Têxtil Sul', categoria: 'Matéria-Prima / Tecidos', centroCusto: 'CC-02', valor: 4850.00, formaPagamento: 'Boleto', fornecedor: 'Malharia Têxtil Sul' },
      { id: 'LAN-202', data: isoDiasRelativos(-12), tipo: 'Entrada', status: 'Confirmado', descricao: 'Quitação Pedido #226 (Construtora Rocha Forte)', categoria: 'Vendas de Uniformes', centroCusto: 'CC-01', valor: 3480.00, formaPagamento: 'PIX', cliente: 'Construtora Rocha Forte', pedidoNumero: 226 },
      { id: 'LAN-203', data: isoDiasRelativos(-10), tipo: 'Saida', status: 'Pago', descricao: 'Costura Terceirizada Lote #215 - Facção Ponto Fino', categoria: 'Facção & Costura Terceirizada', centroCusto: 'CC-03', valor: 1250.00, formaPagamento: 'PIX', fornecedor: 'Facção Ponto Fino' },
      { id: 'LAN-204', data: isoDiasRelativos(-8), tipo: 'Entrada', status: 'Confirmado', descricao: 'Quitação Pedido #227 (Clínica Vida Plena)', categoria: 'Vendas de Uniformes', centroCusto: 'CC-01', valor: 4700.00, formaPagamento: 'PIX', cliente: 'Clínica Vida Plena', pedidoNumero: 227 },
      { id: 'LAN-205', data: isoDiasRelativos(-6), tipo: 'Saida', status: 'Pago', descricao: 'Frete Rodoviário Entregas SC/PR - Via Sul Logística', categoria: 'Logística & Frete', centroCusto: 'CC-05', valor: 420.00, formaPagamento: 'Transferência TED', fornecedor: 'Via Sul Logística' },
      { id: 'LAN-206', data: isoDiasRelativos(-5), tipo: 'Saida', status: 'Pago', descricao: 'Compra Brim Pesado 260g - Santista Têxtil', categoria: 'Matéria-Prima / Tecidos', centroCusto: 'CC-02', valor: 3290.00, formaPagamento: 'Boleto', fornecedor: 'Santista Têxtil' },
      { id: 'LAN-207', data: isoDiasRelativos(-4), tipo: 'Entrada', status: 'Confirmado', descricao: 'Sinal 50% Pedido #204 (Restaurante Sabor da Serra)', categoria: 'Vendas de Uniformes', centroCusto: 'CC-01', valor: 1410.00, formaPagamento: 'PIX', cliente: 'Restaurante Sabor da Serra', pedidoNumero: 204 },
      { id: 'LAN-208', data: isoDiasRelativos(-3), tipo: 'Saida', status: 'Pago', descricao: 'Insumos DTF (Filme 58cm + Poliamida) - DTF Pro', categoria: 'Insumos de Estamparia', centroCusto: 'CC-02', valor: 1180.00, formaPagamento: 'PIX', fornecedor: 'DTF Pro Suprimentos' },
      { id: 'LAN-209', data: isoDiasRelativos(-2), tipo: 'Entrada', status: 'Confirmado', descricao: 'Quitação Pedido #220 (Supermercado Bom Preço)', categoria: 'Vendas de Uniformes', centroCusto: 'CC-01', valor: 4400.00, formaPagamento: 'PIX', cliente: 'Supermercado Bom Preço', pedidoNumero: 220 },
      { id: 'LAN-210', data: isoDiasRelativos(-1), tipo: 'Saida', status: 'Pago', descricao: 'Serviço Facção Costura Jalecos - Oficina Vale', categoria: 'Facção & Costura Terceirizada', centroCusto: 'CC-03', valor: 980.00, formaPagamento: 'PIX', fornecedor: 'Oficina Vale' },
      { id: 'LAN-211', data: isoDiasRelativos(1), tipo: 'Saida', status: 'Pendente', descricao: 'Boleto Fiação Vale do Itajaí (Malha PV)', categoria: 'Matéria-Prima / Tecidos', centroCusto: 'CC-02', valor: 2740.00, formaPagamento: 'Boleto', fornecedor: 'Fiação Vale do Itajaí' },
      { id: 'LAN-212', data: isoDiasRelativos(3), tipo: 'A Receber', status: 'Pendente', descricao: 'Saldo 50% Pedido #209 (Metalúrgica Aço Forte)', categoria: 'Vendas de Uniformes', centroCusto: 'CC-01', valor: 2100.00, formaPagamento: 'Boleto', cliente: 'Metalúrgica Aço Forte', pedidoNumero: 209 },
      { id: 'LAN-213', data: isoDiasRelativos(4), tipo: 'Saida', status: 'Pendente', descricao: 'Frete Correios / Jadlog Remessas Semanais', categoria: 'Logística & Frete', centroCusto: 'CC-05', valor: 365.00, formaPagamento: 'Boleto', fornecedor: 'Jadlog Express' },
      { id: 'LAN-214', data: isoDiasRelativos(7), tipo: 'Saida', status: 'Pendente', descricao: 'Fechamento Quinzenal Facção Ponto Fino', categoria: 'Facção & Costura Terceirizada', centroCusto: 'CC-03', valor: 1890.00, formaPagamento: 'PIX', fornecedor: 'Facção Ponto Fino' },
      { id: 'LAN-215', data: isoDiasRelativos(10), tipo: 'A Receber', status: 'Pendente', descricao: 'Fatura Pedido #216 (Restaurante Sabor da Serra)', categoria: 'Vendas de Uniformes', centroCusto: 'CC-01', valor: 1995.00, formaPagamento: 'Boleto', cliente: 'Restaurante Sabor da Serra', pedidoNumero: 216 }
    ];

    const despesasFixas = lancamentosFinanceiros
      .filter(l => l.tipo === 'Saida')
      .map((l, idx) => ({
        id: `DESP-20${idx + 1}`,
        descricao: l.descricao,
        categoria: l.categoria,
        centroCusto: l.centroCusto,
        valor: l.valor,
        valorMensal: l.valor,
        dataVencimento: l.data,
        formaPagamentoPrevista: l.formaPagamento,
        recorrencia: 'Única',
        fornecedorFavorecido: l.fornecedor || 'Fornecedor',
        status: l.status === 'Pago' ? 'Pago' : 'Pendente',
        dataPagamento: l.status === 'Pago' ? l.data : null,
        valorPago: l.status === 'Pago' ? l.valor : null,
        lancamentoId: l.id,
        ultimaModificacaoMs: Date.now()
      }));

    return { lancamentosFinanceiros, despesasFixas };
  }

  function construirBancoSandboxIA() {
    const base = JSON.parse(JSON.stringify(window.ERP_INITIAL_DATA || {}));
    const clientes = gerarClientesFicticios();
    const { pedidos, ordensServico } = gerarPedidosEOrdens(clientes);
    const { lancamentosFinanceiros, despesasFixas } = gerarFinanceiroFicticio();
    const estoque = gerarEstoqueFicticio();

    base.versao = 'SANDBOX_IA_V1';
    base.clientes = clientes;
    base.pedidos = pedidos;
    base.ordensServico = ordensServico;
    base.lancamentosFinanceiros = lancamentosFinanceiros;
    base.despesasFixas = despesasFixas;
    base.estoque = estoque;
    base.compras = [];
    base.notasFiscais = [];
    base.quarentena = pedidos.filter(p => p.status === 'Quarentena').map(p => ({ id: p.id, pedidoNumero: p.numero }));
    return base;
  }

  window.carregarDadosFicticiosIA = function () {
    const bancoSandbox = construirBancoSandboxIA();
    const chave = obterChaveStorageAtiva();
    try {
      localStorage.setItem(SANDBOX_FLAG_KEY, '1');
      localStorage.setItem(chave, JSON.stringify(bancoSandbox));
      if (chave !== 'texfy_erp_prod_v8') {
        localStorage.setItem('texfy_erp_prod_v8', JSON.stringify(bancoSandbox));
      }
      console.log('[SANDBOX IA] Base fictícia carregada com sucesso:', {
        chave,
        clientes: bancoSandbox.clientes.length,
        pedidos: bancoSandbox.pedidos.length,
        lancamentosFinanceiros: bancoSandbox.lancamentosFinanceiros.length,
        estoque: bancoSandbox.estoque.length
      });
    } catch (e) {
      console.error('[SANDBOX IA] Erro ao gravar dados fictícios no localStorage:', e);
      return false;
    }
    window.location.reload();
    return true;
  };

  window.resetarDadosFicticiosIA = function () {
    const chave = obterChaveStorageAtiva();
    try {
      localStorage.removeItem(SANDBOX_FLAG_KEY);
      localStorage.removeItem(chave);
      localStorage.removeItem('texfy_erp_prod_v8');
      console.log('[SANDBOX IA] Dados fictícios removidos. Recarregando ERP limpo...');
    } catch (e) {
      console.error('[SANDBOX IA] Erro ao limpar sandbox:', e);
    }
    window.location.reload();
    return true;
  };

  function injetarBotaoSandboxSidebar() {
    const sidebar = document.getElementById('sidebar');
    const footer = document.getElementById('sidebarUserFooter');
    if (!sidebar || !footer || document.getElementById('btnSandboxCarregarDadosIA')) return;

    const ativo = localStorage.getItem(SANDBOX_FLAG_KEY) === '1';
    const wrapper = document.createElement('div');
    wrapper.id = 'sandboxIaControls';
    wrapper.style.cssText = 'padding: 0 12px 8px 12px; display: flex; gap: 6px; align-items: center;';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'btnSandboxCarregarDadosIA';
    btn.textContent = ativo ? '🧪 Resetar Dados IA' : '🧪 Carregar Dados IA';
    btn.title = 'Modo Sandbox IA (exclusivo localhost:8081 — nunca envia ao Supabase)';
    btn.style.cssText = [
      'width: 100%',
      'display: flex',
      'align-items: center',
      'justify-content: center',
      'gap: 6px',
      ativo
        ? 'background: rgba(245, 158, 11, 0.16); color: #fbbf24; border: 1px dashed rgba(245, 158, 11, 0.45);'
        : 'background: rgba(15, 23, 42, 0.45); color: #94a3b8; border: 1px dashed rgba(148, 163, 184, 0.35);',
      'font-size: 11px',
      'padding: 6px 10px',
      'border-radius: 6px',
      'font-weight: 700',
      'cursor: pointer',
      'transition: all 0.2s'
    ].join('; ');

    btn.addEventListener('click', function () {
      if (ativo) {
        if (confirm('🧪 Modo Sandbox IA:\nDeseja recarregar os dados fictícios (OK) ou resetar para vazio?\n\nClique em OK para recarregar os 28 pedidos fictícios.')) {
          window.carregarDadosFicticiosIA();
        }
      } else {
        window.carregarDadosFicticiosIA();
      }
    });

    wrapper.appendChild(btn);

    if (ativo) {
      const btnLimpar = document.createElement('button');
      btnLimpar.type = 'button';
      btnLimpar.id = 'btnSandboxLimparDadosIA';
      btnLimpar.textContent = '🗑️';
      btnLimpar.title = 'Limpar dados fictícios do Sandbox IA';
      btnLimpar.style.cssText = 'background: rgba(239, 68, 68, 0.14); color: #f87171; border: 1px dashed rgba(239, 68, 68, 0.4); font-size: 11px; padding: 6px 8px; border-radius: 6px; cursor: pointer;';
      btnLimpar.addEventListener('click', function () {
        window.resetarDadosFicticiosIA();
      });
      wrapper.appendChild(btnLimpar);
    }

    sidebar.insertBefore(wrapper, footer);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', injetarBotaoSandboxSidebar);
  } else {
    injetarBotaoSandboxSidebar();
  }
})();

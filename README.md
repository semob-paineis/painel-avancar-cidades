# Painel de Monitoramento — Avançar Cidades – Mobilidade Urbana

Ministério das Cidades · Secretaria Nacional de Mobilidade (SEMOB)
Versão 1.0 — protótipo para validação interna (15/12/2026).

Painel de acompanhamento das propostas do programa **Avançar Cidades –
Mobilidade Urbana** (financiamento com recursos do FGTS, Pró-Transporte).
Derivado do Painel Grandes e Médias Cidades: mesma identidade visual,
arquitetura, assistente, Radar de Propostas, exportação e auditorias, com
indicadores próprios para um programa de qualificação viária em municípios
de pequeno e médio porte.

**O que o painel mede.** A base não registra quantitativos físicos (km, m²,
unidades). Por decisão da SEMOB (15/12/2026), o painel mede o investimento
pelo **valor**: tipologia, porte (faixa de apoio), componentes citados no
escopo, conversão em contratação e desembolso.

---

## 1. Estrutura do projeto

```
painel-avancar-cidades/
├── index.html                   Painel principal
├── propostas.html               Radar de Propostas (listagem detalhada)
├── dados.json                   Base do painel      (gerada)
├── propostas.json               Base do Radar       (gerada)
├── gerar_dados.py               Planilha → dados.json
├── gerar_propostas.py           Planilha → propostas.json
├── verificar.py                 Vínculo BASEDEDADOS × Classificação
├── diff_planilhas.py            Diferenças entre duas versões da planilha
├── diff_painel.py               Diferenças entre dois dados.json
├── auditoria/                   Auditorias de ponta a ponta (ver LEIA-ME.md)
├── dados/                       Planilha de referência (fora do Git)
└── assets/
    ├── css/                     tokens.css (paleta gov.br, temas) e painel.css
    └── js/
        ├── nucleo/              formato.js, dados.js (cálculo único), dica.js
        ├── componentes/         indicadores, funil, infraestrutura, gráficos,
        │                        mapa, tabelas, exportar, assistente
        ├── vendor/              Chart.js, html2canvas, jsPDF (cópia local)
        ├── dados-embutido.js    Espelho de dados.json      (gerado)
        ├── propostas-embutido.js  Espelho de propostas.json (gerado)
        ├── painel.js            Orquestração do index.html
        └── propostas.js         Orquestração do propostas.html
```

Dados, estado, cálculo, renderização e interação são camadas separadas. Todos
os componentes recebem o resultado de `PG.Dados.calcular()`; o assistente e as
auditorias usam as mesmas funções.

> **A planilha não vai para o repositório.** O repositório é público e
> `dados/*.xlsx` está no `.gitignore`. Os arquivos gerados (`dados.json`,
> `propostas.json` e os `*-embutido.js`) contêm apenas os campos exibidos.

---

## 2. Como executar

Abra `index.html` no navegador (os dados embutidos dispensam servidor), ou:

```bash
python -m http.server 8000      # e acesse http://localhost:8000
```

Publicação: GitHub Pages a partir da branch `main` (raiz do repositório).

---

## 3. Fonte de dados

Planilha de referência `projeto_avancar_cidades_INDICADORES.xlsx`:

| Aba | Papel |
|---|---|
| BASEDEDADOS | Cópia da BASE GERAL do BD Novo PAC Unificado (cabeçalho na linha 2). O ETL lê só `Tipo = Avançar Cidades`. |
| Classificação | Uma linha por proposta, ligada pelo **número da proposta**: tipologia, critério, 9 componentes (Sim/vazio) e situação da classificação. |
| Dados para Painel | Os mesmos totais por fórmula, com conferência, para bater com o painel. |
| Lista de Projetos | Consulta no Excel (o Radar lê a BASEDEDADOS). |
| Qualidade da base, Catálogo de Indicadores, Legenda, Data Sources | Documentação. |

### Classificação

- **Tipologia** (exclusiva, soma o total): Qualificação viária; Sistema viário
  estrutural; Qualificação viária e mobilidade ativa; Qualificação viária com
  estudos e planos; Transporte público coletivo; Estudos, projetos e planos.
- **Porte** (calculado pelo apoio): Até R$ 10 mi; R$ 10 a 30 mi; R$ 30 a 100
  mi; Acima de R$ 100 mi. É o seletor “Porte (apoio)” do topo.
- **Componentes** (não aditivos): pavimentação, drenagem, sinalização,
  iluminação, obras estruturais, calçadas e acessibilidade, mobilidade ativa,
  transporte coletivo, estudos e planos.

Proposta nova sem linha na Classificação recebe classificação automática (as
mesmas palavras-chave da planilha) e o alerta “classificação automática” para
validação.

---

## 4. Rotina de atualização (semanal)

O fluxo é o mesmo do painel Grandes e Médias, com uma etapa a menos (não há
aba Indicadores de Obra) e uma a mais (classificar propostas novas):

1. **BD Unificado** — atualizar a BASE GERAL (rotina já existente).
2. **Planilha de referência** — colar a BASE GERAL na BASEDEDADOS (a partir da
   linha 3) e salvar a versão anterior.
3. **Classificação** — `python verificar.py dados/projeto_avancar_cidades_INDICADORES.xlsx`
   lista propostas novas sem linha na aba; incluir a linha (número da
   proposta), tipologia e componentes, com situação “Sugerida” ou “Validada SEMOB”.
4. **ETL** — `python gerar_dados.py` e `python gerar_propostas.py`. Os dois
   imprimem a conferência com a aba Dados para Painel.
5. **Auditorias** — sequência em `auditoria/LEIA-ME.md`.
6. **Relatório de alterações** — `python diff_planilhas.py <anterior.xlsx> <nova.xlsx>`
   e `python diff_painel.py <dados_anterior.json> dados.json`.
7. **Publicação** — commit dos arquivos gerados e push para `main`.

---

## 5. Onde mexer

| Arquivo | Bloco | O que controla |
|---|---|---|
| `gerar_dados.py` | 1. MAPEAMENTO | Abas, linhas de cabeçalho, nomes de coluna |
| `gerar_dados.py` | 2. REGRAS | Escopo, situação → etapa, tipologias, componentes, faixas, alertas |
| `gerar_dados.py` | 3. TEXTOS | Título, subtítulo, rodapé |
| `gerar_propostas.py` | 1 e 2 | Colunas do Radar, agrupamento de situações |
| `assistente.js` | `BASE_CONCEITOS`, `DIMENSOES` | Conceitos e dimensões do assistente |

Títulos de coluna são comparados sem acento, caixa ou espaços extras.

---

## 6. Dependências

Python 3 com `openpyxl`. Navegador sem dependência externa (bibliotecas em
`assets/js/vendor/`, todas MIT). Auditorias de navegador: Node + Playwright.

---

## 7. Conferência da versão 1.0 (base de 15/12/2026)

| Indicador | Painel | Planilha (Dados para Painel) |
|---|---|---|
| Propostas selecionadas | 58 | 58 |
| Apoio selecionado | R$ 4.353.654.200,95 | idem |
| Propostas contratadas | 30 | 30 |
| Valor contratado | R$ 1.100.087.174,33 | idem |
| Valor desembolsado | R$ 228.484.934,47 | idem |
| Municípios / UFs | 44 / 9 | 44 / 9 |

Auditorias executadas sem divergência: ETL × planilha (58 registros), cálculo
× independente (390 combinações de filtros), tela (60 detalhes), CSV e Radar,
assistente (7.600 perguntas e 34 conferências pela interface), unidade em
bilhões e responsividade.

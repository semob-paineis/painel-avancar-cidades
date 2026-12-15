"""AUDITORIA (a): planilha -> dados.json (Avançar Cidades).

Recalcula, direto do .xlsx e sem usar gerar_dados.py, os campos de cada
registro do programa e a classificação (tipologia, componentes, porte) de cada
proposta, e compara com dados.json.

Uso: python3 a_etl_vs_planilha.py <planilha.xlsx> <dados.json>
"""
import json, sys, unicodedata
import openpyxl

XLSX = sys.argv[1]
DADOS = sys.argv[2]

TIPOS = ["Avançar Cidades"]
SIT_ETAPA_BASE = {"Contratada": "contratado", "Contratação parcial": "contratado",
             "Em licitação": "contratado", "Em andamento": "contratado",
             "Concluído": "contratado", "Em ação preparatória": "aContratar",
             "Desistência": "desistencia", "Cancelada": "desistencia",
             "Habilitada": "habilitada",
             "Desistência da Habilitação": "desistenciaHabilitacao"}
SIT_ETAPA = {k.lower(): v for k, v in SIT_ETAPA_BASE.items()}
CANON = {k.lower(): k for k in SIT_ETAPA_BASE}
TIPOLOGIAS = ["Qualificação viária", "Sistema viário estrutural",
              "Qualificação viária e mobilidade ativa", "Qualificação viária com estudos e planos",
              "Transporte público coletivo", "Estudos, projetos e planos"]
# Coluna da aba Classificação -> chave do componente no dados.json
COMPONENTES = {"Pavimentação e recapeamento": "pavimentacao", "Drenagem": "drenagem",
               "Sinalização viária": "sinalizacao", "Iluminação": "iluminacao",
               "Obras estruturais (anel, duplicação, OAE)": "estruturais",
               "Calçadas e acessibilidade": "calcadas",
               "Mobilidade ativa (ciclovia / TNM)": "ativa",
               "Transporte público coletivo": "coletivo",
               "Estudos, projetos e planos": "estudos"}
FAIXAS = [("Até R$ 10 mi", 10e6), ("R$ 10 a 30 mi", 30e6), ("R$ 30 a 100 mi", 100e6),
          ("Acima de R$ 100 mi", None)]


def norm(v):
    s = unicodedata.normalize("NFD", str(v or "")).encode("ascii", "ignore").decode()
    return " ".join(s.lower().split())


def txt(v):
    if v is None: return None
    s = str(v).replace(" ", " ").strip()
    return s or None


def num(v):
    if isinstance(v, (int, float)): return float(v)
    if v is None: return 0.0
    s = str(v).replace("R$", "").replace(".", "").replace(",", ".").strip()
    try: return float(s)
    except ValueError: return 0.0


def faixa(apoio):
    for rot, teto in FAIXAS:
        if teto is None or apoio <= teto: return rot


erros, avisos = [], []
def check(cond, msg):
    if not cond: erros.append(msg)


wb = openpyxl.load_workbook(XLSX, data_only=True)
base = wb["BASEDEDADOS"]
cab = {}
for c in range(1, base.max_column + 1):
    t = norm(base.cell(2, c).value)
    if t and t not in cab: cab[t] = c
C = {k: cab.get(norm(v)) for k, v in {
    "tipo": "Tipo", "proposta": "Proposta", "uf": "UF", "municipio": "Município Principal",
    "situacao": "Situação Contrato", "apoio": "Apoio", "valorContratado": "Valor contratado",
    "valorLiberado": "Valor liberado/desembolsado", "contrapartida": "Contrapartida",
    "empreendimento": "Empreendimento", "agente": "Agente Financeiro",
}.items()}
faltando = [k for k, v in C.items() if not v]
check(not faltando, f"colunas não encontradas na BASEDEDADOS: {faltando}")
if faltando:
    print("ERROS:", erros); sys.exit(1)

pacote = json.load(open(DADOS, encoding="utf-8"))
regs = {r["id"]: r for r in pacote["registros"]}

NOME_DA_UF = {"MG": "Minas Gerais", "MS": "Mato Grosso do Sul", "PR": "Paraná", "RS": "Rio Grande do Sul",
              "SC": "Santa Catarina", "SP": "São Paulo", "GO": "Goiás", "MT": "Mato Grosso",
              "RJ": "Rio de Janeiro", "ES": "Espírito Santo", "BA": "Bahia", "PE": "Pernambuco",
              "CE": "Ceará", "TO": "Tocantins", "DF": "Distrito Federal"}
def sem_estado(m, uf):
    if not m: return m
    suf = ", " + NOME_DA_UF.get((uf or "").upper(), "\0")
    return m[: -len(suf)].strip() if m.endswith(suf) else m

# ---- 1. classificação (chave = número da proposta) -------------------------
cl = wb["Classificação"]
ccab = {norm(cl.cell(5, c).value): c for c in range(1, cl.max_column + 1) if cl.cell(5, c).value}
c_chave, c_tip = ccab.get(norm("Proposta (chave)")), ccab.get(norm("Tipologia"))
check(c_chave and c_tip, "aba Classificação sem colunas 'Proposta (chave)' / 'Tipologia'")
classif = {}
for l in range(6, cl.max_row + 1):
    k = txt(cl.cell(l, c_chave).value)
    if not k or norm(k) == "total": continue
    comps = sorted(ch for rot, ch in COMPONENTES.items()
                   if ccab.get(norm(rot)) and norm(cl.cell(l, ccab[norm(rot)]).value) == "sim")
    tip = txt(cl.cell(l, c_tip).value)
    check(tip in TIPOLOGIAS, f"Classificação linha {l}: tipologia {tip!r} fora da lista")
    check(k not in classif, f"Classificação linha {l}: proposta {k} repetida")
    classif.setdefault(k, {"tipologia": tip, "componentes": comps})

# ---- 2. campos de cada registro -------------------------------------------
vistos, propostas_base = 0, set()
for l in range(3, base.max_row + 1):
    tipo = txt(base.cell(l, C["tipo"]).value)
    if tipo not in TIPOS:
        check(l not in regs, f"linha {l}: tipo {tipo!r} não deveria estar em dados.json")
        continue
    r = regs.get(l)
    if r is None:
        check(False, f"linha {l} da BASEDEDADOS ausente em dados.json"); continue
    vistos += 1
    prop = txt(base.cell(l, C["proposta"]).value)
    propostas_base.add(prop)
    check(r["proposta"] == prop, f"linha {l}: proposta {prop!r} x {r['proposta']!r}")
    uf = txt(base.cell(l, C["uf"]).value)
    for campo, esperado in (("tipo", tipo), ("uf", uf),
                            ("municipio", sem_estado(txt(base.cell(l, C["municipio"]).value), uf)),
                            ("empreendimento", txt(base.cell(l, C["empreendimento"]).value)),
                            ("agente", txt(base.cell(l, C["agente"]).value))):
        check(r[campo] == esperado, f"linha {l}: {campo} planilha={esperado!r} json={r[campo]!r}")
    sit = txt(base.cell(l, C["situacao"]).value)
    check(r["situacao"] == CANON.get((sit or "").lower(), sit), f"linha {l}: situação {sit!r}")
    check(r["etapa"] == SIT_ETAPA.get((sit or "").lower()), f"linha {l}: etapa de {sit!r}")
    for campo in ("apoio", "valorContratado", "valorLiberado", "contrapartida"):
        esperado = round(num(base.cell(l, C[campo]).value), 2)
        check(abs((r[campo] or 0) - esperado) < 0.01, f"linha {l}: {campo} planilha={esperado} json={r[campo]}")
    check(r["faixa"] == faixa(r["apoio"]), f"linha {l}: porte {r['faixa']!r} x {faixa(r['apoio'])!r}")
    c = classif.get(prop)
    if c:
        check(r["tipologia"] == c["tipologia"], f"linha {l}: tipologia {r['tipologia']!r} x aba {c['tipologia']!r}")
        check(sorted(r["componentes"]) == c["componentes"],
              f"linha {l}: componentes {sorted(r['componentes'])} x aba {c['componentes']}")
    else:
        avisos.append(f"linha {l}: proposta {prop} sem linha na aba Classificação — "
                      f"o painel usou a classificação automática '{r['tipologia']}'")
        check("classificacaoAutomatica" in (r.get("alertas") or []), f"linha {l}: falta alerta de classificação automática")

check(vistos == len(regs), f"registros: planilha={vistos} json={len(regs)}")
sobras = sorted(set(classif) - propostas_base)
if sobras:
    avisos.append(f"{len(sobras)} proposta(s) na Classificação sem registro na base: {sobras[:10]}")

tot_apoio = sum(r["apoio"] for r in regs.values())
print(f"registros conferidos: {vistos} · propostas na Classificação: {len(classif)} · "
      f"apoio total R$ {tot_apoio:,.2f}")
if avisos:
    print(f"AVISOS ({len(avisos)}) — não são divergências de cálculo:")
    for a in avisos: print("  -", a)
print(f"ERROS: {len(erros)}")
for e in erros[:40]: print("  -", e)
sys.exit(1 if erros else 0)

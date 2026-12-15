#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
================================================================================
 GERAR_PROPOSTAS.PY — Radar de Propostas do Painel Grandes e Médias Cidades
 Ministério das Cidades / Secretaria Nacional de Mobilidade — SEMOB
================================================================================

O QUE ESTE SCRIPT FAZ
---------------------
Lê a aba BASEDEDADOS — a mesma fonte dos indicadores — e produz a base do
Radar de Propostas:

    Excel (aba BASEDEDADOS)
        |
        v
    gerar_propostas.py       <-- recorte e rótulos do Radar
        |
        +--> propostas.json
        +--> assets/js/propostas-embutido.js
        |
        v
    propostas.html

POR QUE DOIS SCRIPTS
--------------------
gerar_dados.py lê a base analítica e alimenta os indicadores; este script monta
a listagem pública. Os dois leem a MESMA aba (BASEDEDADOS), então o painel e o
Radar não podem divergir.

Até 07/10/2026 este script lia a aba "Lista de Projetos", um espelho da
BASEDEDADOS feito por fórmula, linha a linha (a linha 140 da Lista aponta para
BASEDEDADOS!F516 e assim por diante). Quando foram inseridas linhas na
BASEDEDADOS, as referências não acompanharam: as 38 linhas do bloco Migrado
Novo PAC passaram a mostrar os dados de outras propostas, 11 linhas abaixo —
no Radar apareciam compras de ônibus do Refrota no lugar de corredores. Ler a
fonte primária elimina essa classe de erro; a aba continua útil para consulta
no Excel, mas não alimenta mais o painel.

ONDE MEXER QUANDO A PLANILHA MUDAR
----------------------------------
Somente no bloco "MAPEAMENTO DA PLANILHA". Para incluir uma coluna nova na
tabela, acrescente a chave aqui e um item em COLUNAS_TABELA — a página monta o
cabeçalho, os filtros e a ordenação a partir dessa lista, sem alteração de HTML.

COMO USAR
---------
    pip install openpyxl
    python gerar_propostas.py
    python gerar_propostas.py --planilha dados/minha_planilha.xlsx
================================================================================
"""

import argparse
import json
import os
import re
import unicodedata
from datetime import datetime

try:
    from zoneinfo import ZoneInfo
    FUSO = ZoneInfo("America/Sao_Paulo")
except ImportError:
    from datetime import timezone, timedelta
    FUSO = timezone(timedelta(hours=-3))


# =============================================================================
#  1. MAPEAMENTO DA PLANILHA
# =============================================================================

PLANILHA_PADRAO = "dados/teste_grandes_e_medias.xlsx"

ABA_LISTA = "Lista de Projetos"
LINHA_CABECALHO = 3
LINHA_PRIMEIRO_DADO = 4

COLUNAS = {
    "classificacao":   "Classificação",
    "tipo":            "Tipo",
    "uf":              "UF",
    "municipio":       "Município Principal",
    "proponente":      "Proponente",
    "empreendimento":  "Empreendimento",
    "apoio":           "Apoio",
    "valorContratado": "Valor contratado",
    "situacao":        "Situação Contrato",
    "situacaoExecucao": "Situação da execução",
}

# Definição da tabela do Radar. A página lê esta lista para montar cabeçalho,
# filtros por coluna, ordenação e busca. Ordem aqui = ordem na tela.
#   tipo: "texto" | "moeda" | "numero" | "percentual" | "selo"
#   filtro: True liga o filtro por valores distintos naquela coluna
COLUNAS_TABELA = [
    {"chave": "grupo",           "titulo": "Situação",      "tipo": "selo",   "filtro": True,  "largura": "120px"},
    {"chave": "tipo",            "titulo": "Modalidade",    "tipo": "texto",  "filtro": True,  "largura": "150px"},
    {"chave": "uf",              "titulo": "UF",            "tipo": "texto",  "filtro": True,  "largura": "64px"},
    {"chave": "municipio",       "titulo": "Município",     "tipo": "texto",  "filtro": True,  "largura": "170px"},
    {"chave": "proponente",      "titulo": "Proponente",    "tipo": "texto",  "filtro": True,  "largura": "210px"},
    {"chave": "empreendimento",  "titulo": "Empreendimento","tipo": "texto",  "filtro": False, "largura": "300px"},
    {"chave": "apoio",           "titulo": "Apoio federal (R$)", "tipo": "moeda",  "filtro": False, "largura": "150px"},
    {"chave": "valorContratado", "titulo": "Contratado (R$)","tipo": "moeda", "filtro": False, "largura": "140px"},
    {"chave": "pctMigrado",      "titulo": "Migrado ao Novo PAC", "tipo": "percentual", "filtro": False, "largura": "120px"},
    {"chave": "situacao",        "titulo": "Situação do contrato", "tipo": "texto", "filtro": True, "largura": "170px"},
    {"chave": "situacaoExecucao", "titulo": "Situação da execução", "tipo": "texto", "filtro": True, "largura": "170px"},
]


# =============================================================================
#  2. REGRAS DE NEGÓCIO
# =============================================================================

# Regra de escopo (30/09/2026): o painel acompanha apenas propostas
# SELECIONADAS em diante. Situações "Habilitada" e "Desistência da Habilitação"
# (coluna S da BASEDEDADOS) não entram no Radar.
SITUACOES_FORA_DO_ESCOPO = {"habilitada", "desistencia da habilitacao"}

# Agrupamento usado na legenda e nos cartões de resumo do Radar.
SITUACAO_PARA_GRUPO = {
    "Contratada": "Contratados", "Contratação parcial": "Contratados",
    "Em licitação": "Contratados", "Em andamento": "Contratados",
    "Concluído": "Contratados",
    "Em ação preparatória": "A contratar",
    "Desistência": "Desistências", "Cancelada": "Desistências",
}

LEGENDA = [
    {"grupo": "Contratados",  "descricao": "Contratada, contratação parcial, em licitação, em andamento e concluída"},
    {"grupo": "A contratar",  "descricao": "Selecionada, em ação preparatória para contratação"},
    {"grupo": "Desistências", "descricao": "Desistência e cancelamento, em qualquer etapa"},
    {"grupo": "Migrado",      "descricao": "Empreendimento vindo de programa anterior: o apoio federal é o investimento original do empreendimento; o contratado é só a parcela migrada ao Novo PAC"},
]

ORDEM_GRUPOS = ["Contratados", "A contratar", "Desistências"]


def log(nivel, msg):
    prefixo = {"ok": "[OK]   ", "info": "[INFO] ", "erro": "[ERRO] ",
               "aviso": "[AVISO]"}
    print(f"  {prefixo.get(nivel, '')} {msg}")


def normalizar(t):
    if t is None:
        return ""
    t = unicodedata.normalize("NFKD", str(t))
    t = "".join(c for c in t if not unicodedata.combining(c))
    return re.sub(r"\s+", " ", t).strip().lower()


def texto(v):
    if isinstance(v, str):
        v = v.replace("\u200b", "").replace("\xa0", " ").strip()
        return v or None
    return v


def numero(v):
    return float(v) if isinstance(v, (int, float)) else 0.0


# =============================================================================
#  3. LEITURA
# =============================================================================

def localizar_colunas(ws):
    titulos = {}
    for c in range(1, ws.max_column + 1):
        t = normalizar(ws.cell(LINHA_CABECALHO, c).value)
        if t and t not in titulos:
            titulos[t] = c

    indices = {}
    for chave, titulo in COLUNAS.items():
        col = titulos.get(normalizar(titulo))
        if col:
            indices[chave] = col
        else:
            log("aviso", f"Coluna '{titulo}' não localizada — o campo "
                         f"'{chave}' sairá vazio.")
    return indices


def extrair(caminho):
    """Propostas do Radar, lidas da BASEDEDADOS pela mesma função que alimenta
    os indicadores — o que garante que as duas telas mostrem os mesmos valores."""
    import gerar_dados

    if not os.path.exists(caminho):
        raise SystemExit(f"Planilha não encontrada: {caminho}")

    log("info", f"Lendo '{gerar_dados.ABA_BASE}' de {caminho}")
    registros = gerar_dados.ler_registros(caminho)[0]

    propostas = []
    excluidas = []
    for r in registros:
        # noEscopo já aplica o recorte das três modalidades do painel.
        if not r.get("noEscopo"):
            continue
        situacao = r.get("situacao")
        if normalizar(situacao) in SITUACOES_FORA_DO_ESCOPO:
            excluidas.append(situacao)
            continue

        apoio = r.get("apoio") or 0.0
        contratado = r.get("valorContratado") or 0.0
        migrado = normalizar(r.get("tipo")) == "migrado novo pac"

        propostas.append({
            # Tudo o que chega aqui passou pelo recorte de seleção: a coluna
            # "Classificação" da antiga listagem só distinguia Selecionada de
            # Habilitada, e as habilitadas ficam de fora.
            "classificacao":   "Selecionada",
            "tipo":            r.get("tipo"),
            "uf":              r.get("uf"),
            "municipio":       r.get("municipio"),
            "proponente":      r.get("proponente"),
            "empreendimento":  r.get("empreendimento"),
            # Migrado Novo PAC: apoio = investimento federal ORIGINAL do
            # empreendimento (é o que a BASEDEDADOS traz na coluna Apoio);
            # valorContratado = só a parcela migrada ao Novo PAC.
            "apoio":           apoio,
            "valorContratado": contratado,
            "migrado":         migrado,
            "pctMigrado":      round(contratado / apoio, 4) if migrado and apoio else None,
            "situacao":        situacao,
            "situacaoExecucao": r.get("execucao"),
            "grupo":           SITUACAO_PARA_GRUPO.get(situacao, "Não classificado"),
        })

    if excluidas:
        resumo_ex = {}
        for sit in excluidas:
            resumo_ex[sit] = resumo_ex.get(sit, 0) + 1
        log("info", f"{len(excluidas)} linha(s) fora do escopo (não listadas): "
                    + ", ".join(f"{k} {v}" for k, v in resumo_ex.items()))
    return propostas


# =============================================================================
#  4. COMPARATIVO COM A VERSÃO ANTERIOR
# =============================================================================

def comparar(novas, caminho_json):
    """Aponta o que mudou desde a última geração — apoio à conferência semanal."""
    if not os.path.exists(caminho_json):
        return
    try:
        with open(caminho_json, encoding="utf-8") as f:
            antigas = json.load(f).get("propostas", [])
    except Exception:
        return

    def chave(p):
        return (p.get("uf"), p.get("municipio"), p.get("empreendimento"))

    mapa_antigo = {chave(p): p for p in antigas}
    mapa_novo = {chave(p): p for p in novas}

    entraram = [k for k in mapa_novo if k not in mapa_antigo]
    sairam = [k for k in mapa_antigo if k not in mapa_novo]
    mudaram = [
        (mapa_antigo[k], mapa_novo[k]) for k in mapa_novo
        if k in mapa_antigo and (
            mapa_antigo[k].get("situacao") != mapa_novo[k].get("situacao")
            or mapa_antigo[k].get("valorContratado") != mapa_novo[k].get("valorContratado"))
    ]

    log("info", f"Antes: {len(antigas)} propostas · Agora: {len(novas)}")
    if entraram:
        log("info", f"{len(entraram)} proposta(s) nova(s) na listagem.")
    if sairam:
        log("info", f"{len(sairam)} proposta(s) não encontrada(s) — confira se "
                     f"não houve apenas mudança de município/empreendimento.")
    for antiga, nova in mudaram:
        detalhe = f"'{antiga.get('situacao')}' -> '{nova.get('situacao')}'"
        if antiga.get("valorContratado") != nova.get("valorContratado"):
            detalhe += (f" | contratado {antiga.get('valorContratado'):,.2f}"
                        f" -> {nova.get('valorContratado'):,.2f}")
        print(f"           {nova.get('uf')} · {nova.get('municipio')}: {detalhe}")


# =============================================================================
#  5. ESCRITA
# =============================================================================

def escrever(pacote, caminho_json, caminho_js):
    with open(caminho_json, "w", encoding="utf-8") as f:
        json.dump(pacote, f, ensure_ascii=False, indent=1)

    os.makedirs(os.path.dirname(caminho_js), exist_ok=True)
    compacto = json.dumps(pacote, ensure_ascii=False, separators=(",", ":"))
    with open(caminho_js, "w", encoding="utf-8") as f:
        f.write("/* Gerado por gerar_propostas.py — não editar à mão.\n"
                "   Espelha propostas.json para permitir abrir a página por\n"
                "   duplo clique (file://). */\n")
        f.write("window.DADOS_PROPOSTAS = " + compacto + ";\n")


def main():
    p = argparse.ArgumentParser(
        description="Gera a base do Radar de Propostas.")
    p.add_argument("--planilha", default=PLANILHA_PADRAO)
    p.add_argument("--saida-json", default="propostas.json")
    p.add_argument("--saida-js", default="assets/js/propostas-embutido.js")
    args = p.parse_args()

    agora = datetime.now(FUSO)
    print("=" * 72)
    print(" RADAR DE PROPOSTAS — geração da listagem")
    print(f" {agora.strftime('%d/%m/%Y %H:%M')}")
    print("=" * 72)

    log("info", f"Lendo '{ABA_LISTA}' de {args.planilha}")
    propostas = extrair(args.planilha)
    log("ok", f"{len(propostas)} proposta(s) extraída(s).")

    print("-" * 72)
    comparar(propostas, args.saida_json)

    resumo = {}
    for p_ in propostas:
        g = p_["grupo"]
        r = resumo.setdefault(g, {"grupo": g, "quantidade": 0,
                                  "apoio": 0.0, "contratado": 0.0})
        r["quantidade"] += 1
        # Migrado: no resumo entra só a parcela migrada (regra do painel)
        r["apoio"] += p_["valorContratado"] if p_["migrado"] else p_["apoio"]
        r["contratado"] += p_["valorContratado"]
    resumo = [resumo[g] for g in ORDEM_GRUPOS if g in resumo] + \
             [v for k, v in resumo.items() if k not in ORDEM_GRUPOS]

    pacote = {
        "meta": {
            "dataAtualizacao": agora.strftime("%d/%m/%Y"),
            "geradoEm": agora.isoformat(timespec="seconds"),
            "origem": os.path.basename(args.planilha),
            "total": len(propostas),
            "colunas": COLUNAS_TABELA,
            "legenda": LEGENDA,
            "resumo": [{**r, "apoio": round(r["apoio"], 2),
                        "contratado": round(r["contratado"], 2)} for r in resumo],
        },
        "propostas": propostas,
    }

    escrever(pacote, args.saida_json, args.saida_js)
    print("-" * 72)
    log("ok", f"Gerado: {args.saida_json}")
    log("ok", f"Gerado: {args.saida_js}")
    print("=" * 72)


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Build a no-key daily discovery catalog from public pages/APIs.

IMDb charts provide movie/TV popularity where available. TVMaze and Kitsu provide
no-key fallback catalogues. Missing sources stay empty; this script never invents
ratings, posters, or titles.
"""
import datetime as dt
import json
import re
import urllib.request
from html.parser import HTMLParser
from pathlib import Path

HEADERS = {"User-Agent": "Mozilla/5.0 (compatible; VELA-CatalogBot/1.0)"}
OUT = Path("public/data/daily-catalog.json")

def get(url):
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=20) as response:
        return response.read()

def imdb_chart(url, limit=30):
    html = get(url).decode("utf-8", "ignore")
    blocks = re.findall(r'<script[^>]+type=["\']application/ld\+json["\'][^>]*>(.*?)</script>', html, re.I | re.S)
    results = []
    def walk(obj):
        if isinstance(obj, dict):
            typ = obj.get("@type")
            if typ in ("Movie", "TVSeries", "TVEpisode"):
                title = obj.get("name")
                image = obj.get("image")
                rating = (obj.get("aggregateRating") or {}).get("ratingValue")
                if title:
                    results.append({"title": title, "poster": image if isinstance(image, str) else "",
                                    "rating": str(rating or ""), "year": str(obj.get("datePublished", ""))[:4],
                                    "overview": obj.get("description", ""), "id": obj.get("url", title)})
            for value in obj.values(): walk(value)
        elif isinstance(obj, list):
            for value in obj: walk(value)
    for block in blocks:
        try: walk(json.loads(block))
        except Exception: pass
    seen=set(); unique=[]
    for item in results:
        key=item["title"].casefold()
        if key not in seen:
            seen.add(key); unique.append(item)
    return unique[:limit]

def tvmaze_schedule(date):
    payload=json.loads(get("https://api.tvmaze.com/schedule?country=US&date="+date))
    items=[]
    for episode in payload:
        show=episode.get("show") or {}
        image=show.get("image") or {}
        rating=(show.get("rating") or {}).get("average")
        items.append({"id":str(show.get("id","")), "title":show.get("name",""),
                      "poster":image.get("original") or image.get("medium") or "",
                      "rating":str(rating or ""), "year":str((show.get("premiered") or "")[:4]),
                      "overview":re.sub("<[^>]+>","",show.get("summary") or ""),
                      "genres":show.get("genres") or []})
    seen=set(); out=[]
    for item in items:
        key=item["title"].casefold()
        if key and key not in seen:
            seen.add(key); out.append(item)
    return out[:60]

def kitsu_trending():
    payload=json.loads(get("https://kitsu.io/api/edge/trending/anime?page%5Blimit%5D=40"))
    items=[]
    for row in payload.get("data",[]):
        a=row.get("attributes") or {}; poster=a.get("posterImage") or {}
        score=a.get("averageRating")
        items.append({"id":row.get("id"),"title":a.get("canonicalTitle") or a.get("titles",{}).get("en") or "Anime",
                      "poster":poster.get("large") or poster.get("original") or "",
                      "rating":str(round(float(score)/10,1)) if score else "",
                      "year":str((a.get("startDate") or "")[:4]),"overview":a.get("synopsis") or ""})
    return items

def safe(call):
    try: return call()
    except Exception as exc:
        print("source unavailable:", type(exc).__name__, str(exc)[:180])
        return []

def main():
    today=dt.datetime.now(dt.timezone.utc).date().isoformat()
    movies=safe(lambda: imdb_chart("https://www.imdb.com/chart/moviemeter/"))
    tv=safe(lambda: imdb_chart("https://www.imdb.com/chart/tvmeter/"))
    schedule=safe(lambda: tvmaze_schedule(today))
    anime=safe(kitsu_trending)
    if not tv: tv=schedule
    variety=[x for x in schedule if any(g.lower() in ("talk show","game show","variety") for g in x.get("genres",[]))]
    if not variety: variety=[x for x in tv if any(w in x["title"].lower() for w in ("show","talk","variety"))]
    short_drama=[x for x in tv if any(w in x.get("title","").lower() for w in ("short","mini","drama"))]
    data={"generatedAt":dt.datetime.now(dt.timezone.utc).isoformat(),"sourcePolicy":"public-no-key; empty means upstream unavailable",
          "sources":{"movies":"IMDb public chart","tv":"IMDb public chart / TVMaze schedule","variety":"TVMaze schedule","anime":"Kitsu trending"},
          "categories":{"电影":movies,"电视剧":tv,"综艺":variety,"动漫":anime,"短剧":short_drama}}
    OUT.parent.mkdir(parents=True,exist_ok=True)
    OUT.write_text(json.dumps(data,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    print({key:len(value) for key,value in data["categories"].items()})

if __name__=="__main__": main()

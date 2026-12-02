"""Dry-run of exactly the 27 approved Commons candidates; never writes to production."""
import json, pathlib, urllib.parse, urllib.request, hashlib, re, html, time, unicodedata
ROOT=pathlib.Path("docs/seo")
OUT=pathlib.Path("pilot-fotos")
OUT.mkdir(exist_ok=True)
items=[x for i in range(1,4) for x in json.loads((ROOT/f"banco-fotos-guia-lote-0{i}.json").read_text())["images"]]
assert len(items)==27 and len({x["source_url"] for x in items})==27
def get(url, limit):
    req=urllib.request.Request(url,headers={"User-Agent":"TurivaGuidePhotoPilot/1.0 (https://turivabrasil.com; editorial license verification)"})
    with urllib.request.urlopen(req,timeout=35) as r:
        if urllib.parse.urlsplit(r.url).hostname not in {"commons.wikimedia.org","upload.wikimedia.org"}:
            raise ValueError("unexpected host")
        data=r.read(limit+1)
        if len(data)>limit: raise ValueError("file exceeds limit")
        return data
def normalized(s):
    s=html.unescape(re.sub(r"<[^>]+>"," ",s))
    return " ".join("".join(c for c in unicodedata.normalize("NFKD",s.casefold()) if not unicodedata.combining(c)).split())
report=[]
for i,item in enumerate(items,1):
    result={"title":item["title"],"source_url":item["source_url"],"expected_author":item["author"],"expected_license":item["license"],"status":"blocked"}
    try:
        src=urllib.parse.urlsplit(item["source_url"])
        assert src.scheme=="https" and src.hostname=="commons.wikimedia.org" and src.path.startswith("/wiki/File:")
        title=urllib.parse.unquote(src.path.removeprefix("/wiki/"))
        params=urllib.parse.urlencode({"action":"query","titles":title,"prop":"imageinfo","iiprop":"url|mime|size|sha1|extmetadata","format":"json","formatversion":"2"})
        pages=json.loads(get("https://commons.wikimedia.org/w/api.php?"+params,4*1024*1024))["query"]["pages"]
        info=pages[0]["imageinfo"][0]
        md=info["extmetadata"]
        license_url=md.get("LicenseUrl",{}).get("value","")
        artist=md.get("Artist",{}).get("value","")
        result.update(actual_license=md.get("LicenseShortName",{}).get("value",""),actual_license_url=license_url,actual_artist=artist)
        if license_url.replace("http:","https:").rstrip("/")!=item["license_url"].rstrip("/"):
            raise ValueError("license mismatch")
        if normalized(item["author"]) not in normalized(artist):
            raise ValueError("author mismatch")
        if info["mime"]!="image/jpeg" or info["size"]>25*1024*1024:
            raise ValueError("unsupported MIME or size")
        if urllib.parse.urlsplit(info["url"]).hostname!="upload.wikimedia.org":
            raise ValueError("unexpected image source")
        data=get(info["url"],25*1024*1024)
        if not data.startswith(b"\xff\xd8\xff") or len(data)!=info["size"]:
            raise ValueError("invalid image or size mismatch")
        digest=hashlib.sha1(data).hexdigest()
        if int(digest,16)!=int(info["sha1"],36) and digest!=info["sha1"]:
            raise ValueError("SHA1 mismatch")
        filename=item["suggested_filename"]
        if not re.fullmatch(r"[a-z0-9-]+\.jpg",filename): raise ValueError("invalid filename")
        (OUT/filename).write_bytes(data)
        result.update(status="downloaded_review_pending",filename=filename,sha1=digest,bytes=len(data),width=info["width"],height=info["height"],credit=item["credit"],license_url=item["license_url"])
    except Exception as error:
        result["reason"]=str(error)[:300]
    report.append(result)
    print(f"{i:02d}/27 {result['status']} {item['title']} {result.get('reason','')}",flush=True)
    time.sleep(1)
(OUT/"report.json").write_text(json.dumps(report,ensure_ascii=False,indent=2))
passed=sum(x["status"]=="downloaded_review_pending" for x in report)
print(f"Pilot downloaded and verified metadata: {passed}/27; visual review and publication remain pending.")

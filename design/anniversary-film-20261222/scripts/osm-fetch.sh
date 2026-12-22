#!/bin/bash
# 住宅街道分 6 塊依序抓（一次一個請求），輪流用兩個鏡像
M=(https://overpass.kumi.systems/api/interpreter https://maps.mail.ru/osm/tools/overpass/api/interpreter)
i=0
for la in 22.610 22.6475 22.685; do for lo in 120.255 120.330; do
  b="$la,$lo,$(python3 -c "print(round($la+0.0375,4))"),$(python3 -c "print(round($lo+0.075,4))")"; f="res-$i.json"; i=$((i+1))
  for k in 0 1 2 3; do
    curl -sS --max-time 80 -G --data-urlencode "data=[out:json][timeout:70];way[\"highway\"~\"^(residential|unclassified|living_street)$\"]($b);out geom;" "${M[$((k%2))]}" -o "$f" 2>/dev/null
    if head -c 1 "$f" | grep -q '{' && python3 -c "import json,sys;d=json.load(open('$f'));sys.exit(0 if len(d['elements'])>50 else 1)" 2>/dev/null; then echo "$f ok $(stat -c %s $f) via $((k%2))"; break; fi; sleep 5
  done; sleep 2
done; done

import json, itertools
nid = itertools.count(1); wid = itertools.count(1000); rid = itertools.count(5000)
nodes = {}; ways = []; rels = []
def node(lat, lon, name=None):
    i = next(nid); n = {"type":"node","id":i,"lat":lat,"lon":lon}
    if name: n["tags"]={"name":name}
    nodes[i]=n; return i
def way(ids):
    w={"type":"way","id":next(wid),"nodes":ids,"geometry":[{"lat":nodes[i]["lat"],"lon":nodes[i]["lon"]} for i in ids]}
    ways.append(w); return w["id"]
def rel(tags, wayids, stops):
    rels.append({"type":"relation","id":next(rid),"tags":dict(type="route",**tags),
      "members":[{"type":"node","ref":s,"role":"stop"} for s in stops]+[{"type":"way","ref":w,"role":""} for w in wayids]})
# Stations
P = lambda lat,lon,n: node(lat,lon,n)
karl = P(48.2003,16.3697,"Karlsplatz"); schwed = P(48.2118,16.3780,"Schwedenplatz"); praters = P(48.2185,16.3924,"Praterstern")
stephan = P(48.2085,16.3726,"Stephansplatz"); hbfU = P(48.1866,16.3779,"Hauptbahnhof")
wm = P(48.2066,16.3847,"Wien Mitte"); prat_s = P(48.2190,16.3935,"Wien Praterstern"); hbf_s = P(48.1850,16.3760,"Wien Hauptbahnhof")
flor = P(48.2567,16.4006,"Wien Floridsdorf"); meid = P(48.1745,16.3335,"Wien Meidling")
modl = P(48.0860,16.2880,"Mödling"); baden=P(48.0070,16.2350,"Baden")
# U1: Praterstern-Schwedenplatz-Stephansplatz-Karlsplatz-Hauptbahnhof
u1 = [way([praters,schwed]), way([schwed,stephan]), way([stephan,karl]), way([karl,hbfU])]
rel({"route":"subway","ref":"U1","name":"U1: Leopoldau => Oberlaa","network":"Wiener Linien","colour":"#ff0000"},u1,[praters,schwed,stephan,karl,hbfU])
rel({"route":"subway","ref":"U1","name":"U1: Oberlaa => Leopoldau","network":"Wiener Linien"},u1[::-1],[hbfU,karl,stephan,schwed,praters])
u4 = [way([karl,P(48.2050,16.3800,None)]), ]
x = node(48.2050,16.3800); u4=[way([karl,x]), way([x,schwed])]
rel({"route":"subway","ref":"U4","name":"U4","network":"Wiener Linien"},u4,[karl,schwed])
# Stammstrecke: Floridsdorf - Praterstern - Wien Mitte - Hbf - Meidling
st = [way([flor,prat_s]), way([prat_s,wm]), way([wm,hbf_s]), way([hbf_s,meid])]
south = [way([meid,modl]), way([modl,baden])]
rel({"route":"train","ref":"S1","name":"S1","network":"VOR","colour":"#e2001a"},st+south[:1],[flor,prat_s,wm,hbf_s,meid,modl])
rel({"route":"train","ref":"S 2","name":"S2","network":"VOR","colour":"#8dc63f"},st,[flor,prat_s,wm,hbf_s,meid])
rel({"route":"train","ref":"S3","name":"S3","network":"VOR","colour":"#e2001a"},st,[flor,prat_s,wm,hbf_s,meid])
# Regional + IC combined on the Südbahn
rel({"route":"train","ref":"REX 1","name":"REX 1 Wien - Wr. Neustadt"},[st[3]]+south,[meid,modl,baden])
rel({"route":"train","ref":"RJX 655","name":"Railjet Express"},[st[3]]+south,[meid,baden])
rel({"route":"train","ref":"R 95","name":"R 95"},south,[modl,baden])
# Trams 1 and 2 share a way, both red -> one stroke
ring = [way([karl, node(48.2030,16.3640), schwed])]
oper=node(48.2030,16.3640)
rel({"route":"tram","ref":"1","name":"Tram 1","network":"Wiener Linien","colour":"#c00000"},ring,[karl,schwed])
rel({"route":"tram","ref":"2","name":"Tram 2","network":"Wiener Linien","colour":"#c00000"},ring,[karl,schwed])
rel({"route":"tram","ref":"D","name":"Tram D","network":"Wiener Linien"},[way([hbf_s, karl])],[hbf_s,karl])
rel({"route":"light_rail","ref":"WLB","name":"Badner Bahn","colour":"#00539f"},[way([karl,meid]), way([meid,baden])],[karl,meid,baden])
open("test/fixtures/rail.json","w").write(json.dumps({"elements":rels+ways+list(nodes.values())}))
# Buses
nodes.clear(); ways.clear(); rels.clear()
a=P(48.2100,16.3600,"Rathaus"); b=P(48.2003,16.3697,"Karlsplatz"); c=P(48.1950,16.3500,"Westbahnhof")
w1=way([a,b]); w2=way([b,c])
rel({"route":"bus","ref":"13A","name":"13A","network":"Wiener Linien"},[w1,w2],[a,b,c])
rel({"route":"bus","ref":"2A","name":"2A","network":"Wiener Linien"},[w1],[a,b])
rel({"route":"bus","ref":"N25","name":"N25","network":"Wiener Linien"},[w2],[b,c])
rel({"route":"bus","ref":"VAB 5","name":"VAB 5 Praterstern - Flughafen"},[w1],[a,b])
rel({"route":"bus","ref":"SV900","name":"Schienenersatzverkehr S-Bahn"},[w2],[b,c])
open("test/fixtures/bus-wien.json","w").write(json.dumps({"elements":rels+ways+list(nodes.values())}))
nodes.clear(); ways.clear(); rels.clear()
m=P(48.0860,16.2880,"Mödling Bahnhof"); h=P(48.0700,16.2600,"Hinterbrühl")
rel({"route":"bus","ref":"364","name":"364","network":"VOR"},[way([m,h])],[m,h])
open("test/fixtures/bus-noe.json","w").write(json.dumps({"elements":rels+ways+list(nodes.values())}))

"""Spelling given to the voice: same sounds as the word, written the way espeak-ng reads correctly."""
import itertools,re
F,D,K,S,SH='\u064e','\u064f','\u0650','\u0652','\u0651'
V='\u064b-\u0650'
SPECIAL={'ﷺ':'صَلَّى اللهُ عَلَيْهِ وَسَلَّمَ'}
PASSIVE={'اسْتُعْمِلَ','افْتُرِضَ','اعْتُبِرَ','اسْتُفِيدَ'}
def one(w):
    init=w[0]=='ا'
    dam=w in PASSIVE
    w=re.sub('([%s])%s'%(V,SH),SH+r'\1',w)            # shadda before its vowel
    w=re.sub('لل[%s]*\u0670?ه'%(SH+F),'ل'+SH+F+'اه',w)     # Allah: long a
    w=w.replace(F+'\u0670','\u0670').replace('\u0670',F+'ا') if '\u0670' in w else w
    # article before a sun letter: the lam is silent
    w=re.sub('(^ا|[%s]ا|لِ)ل(?=[\u0621-\u064a]%s)'%(F+K,SH),r'\1',w)
    if init:
        rest=w[1:]
        art=rest.startswith('ل') or (rest[1:2]==SH and not re.match('ت'+SH+F+'ح',rest))
        w='أ'+(D if dam else F if art else K)+rest
    # joining alif inside a word is silent
    w=re.sub('(?<=[%s])ا(?=[\u0621-\u064a]%s)'%(F+K,S),'',w)
    w=re.sub('(?<=%s)ا'%K,'',w)
    # after a prefix, article before a sun letter
    w=re.sub('^((?:وَ|فَ|كَ|وَبِ|بِ))ا(?=[\u0621-\u064a]%s)'%SH,r'\1',w)
    return w
def respell(w): return ' '.join(one(x) for x in SPECIAL.get(w,w).split())

# Independent reading straight from the harakat, for checking.
C=dict(zip('بتثجحخدذرزسشصضطظعغفقكلمنه',['b','t','θ','dʒ','ħ','χ','d','ð','r','z','s','ʃ','s̪','dˤ','t̪','ð','ʕ','ɣ','f','q','k','l','m','n','h']))
C.update({c:'ʔ' for c in 'ءأإؤئ'}); C.update({'و':'u','ي':'i','ة':'t'})
VO={F:'a',D:'u',K:'i','\u064b':'an','\u064c':'un','\u064d':'in'}
def read(w):
    if ' ' in SPECIAL.get(w,w): return ' '.join(read(x) for x in SPECIAL[w].split())
    if re.search('ا?لل[%s]*ه|لِلّٰه'%(SH+F+'\u0670'),w):
        w=re.sub('(ا?)لل[%s]*ه'%(SH+F+'\u0670'),r'\1ل'+'ل'+SH+'\u0670ه',w) if not w.startswith('لِل') else 'ل'+K+'ل'+SH+'\u0670ه'+K
    out=[];t=re.findall('([\u0621-\u064a])([\u064b-\u0652\u0670]*)',w)
    for i,(c,m) in enumerate(t):
        nxt=t[i+1] if i+1<len(t) else None
        prev=t[i-1] if i else None
        if c=='آ': out.append('ʔaa'); continue
        if c in 'اى':
            if i==0:
                sun=nxt[0]=='ل' and not nxt[1]
                if nxt[0]=='ل': out.append('ʔa')
                else: out.append('ʔu' if w in PASSIVE else 'ʔi')
                continue
            if '\u064b' in prev[1]: continue
            if K in prev[1] or (nxt and (S in nxt[1] or (nxt[0]=='ل' and not nxt[1]))): continue
            if F in prev[1]: out.append('a')
            continue
        if c=='ل' and not m: continue   # silent lam
        cc=C[c]
        if c in 'وي' and not m:
            out.append(cc); continue
        out.append(cc*(2 if SH in m else 1))
        out+= [VO[x] for x in m if x in VO]
        if '\u0670' in m: out.append('a' if F in m else 'aa')
    return ''.join(out)
def norm(p):
    p=re.sub('[ˈˌ.]','',p).replace('w','u').replace('j','i')
    p=re.sub('(dʒ|dˤ|s̪|t̪|.)ː',r'\1\1',p)
    return p

# espeak-ng merges a doubled y or w into a long vowel and misreads a few words outright.
FIX=[('مَشْكُوكٌ','kaˌun','kˌun'),('كَسَمَكٍ','kˌain','kˌin'),('عِلْكًا','kaˌan','kˌan'),('شَاؤُوا','uːˌaː','uː'),
     ('آيَةً','aːˈiːa','aːjˈa'),('آيَةٍ','aːˈiːa','aːjˈa'),('وَالتَّمْيِيزُ','jˈiːiz','jˈiːz'),
     ('وَالْخِثْيِ','jˌiː','jˌi'),('وَلِلسَّعْيِ','jˌiː','jˌi'),('الْمَشْيِ','jˌiː','jˌi'),('بِالْمَشْيِ','jiː','ji'),
     ('مَالِكٍ','kˌain','kˌin'),('مُشْتَرَكٍ','kˌain','kˌin'),('كَانُوا','uːaː','uː'),('الرَّمْيِ','jˌiː','jˌi'),('السَّعْيِ','jˌiː','jˌi')]
FIXED={w for w,_,_ in FIX}
def phonemes(word, phonemize):
    p=''.join(phonemize(respell(word))[0])
    for w,a,b in FIX:
        if w==word:
            assert a in p,(w,p); p=p.replace(a,b)
    # iː or uː before another vowel hides a consonant y or w. Write it out, with the vowel before
    # it long or short, whichever matches the harakat.
    parts=re.split('((?:i\\.?ː|u\\.?ː)(?=\\.?[ˈˌ]?[aiu]))',p)
    for pick in itertools.product((0,1),repeat=len(parts)//2):
        q=list(parts)
        for n,long in enumerate(pick):
            x=q[2*n+1]; q[2*n+1]=(x if long else x[0])+('j' if x[0]=='i' else 'w')
        q=''.join(q)
        if agrees(word,q): return q
    raise ValueError(f'{word}: {p} does not match {read(word)}')
def agrees(word,p): return norm(p)==read(word).replace('nb','mb')   # n before b sounds as m

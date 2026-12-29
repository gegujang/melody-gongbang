"""PC player: lazy local transcription when the selected audio has no score,
plus a basic offline staff renderer. The full OSMD renderer remains preferred
when available. Do not change the public app or relax the iframe CSP.
"""
def patch_score(doc):
    def replace(old,new):
        nonlocal doc
        if doc.count(old)==1:
            doc=doc.replace(old,new,1)
        else:
            start=doc.index('  async function renderScore3(')
            end=doc.index('  function scToSimpleXml(',start)
            section=doc[start:end]
            assert section.count(old)==1, old[:100]
            doc=doc[:start]+section.replace(old,new,1)+doc[end:]
    replace("return { buf, H, bars, lines, syls: customLyr.syls, title: file.name.replace(/\\.[^.]+$/, ''), acc: stems ? stems.acc : null };",
            "return { buf, H, bars, lines, syls: customLyr.syls, title: file.name.replace(/\\.[^.]+$/, ''), acc: stems ? stems.acc : null, audioFile: file.name };")
    start=doc.index('    const scoreXml = B.xml ||')
    end=doc.index('    S.grid = G;',start)
    doc=doc[:start]+"""    // The selected audio may have been sent directly from composition, with
    // no score yet. Prepare its score on demand without delaying playback.
    $('k3vscore').style.display = '';
    let scorePending = null, scoreReady = false;
    ensureScore3 = () => {
      if (scoreReady) return scoreCtl.ensure();
      if (scorePending) return scorePending;
      const box = $('k3scoreBox');
      box.textContent = '악보 준비 중 · 음높이를 분석합니다…';
      scorePending = (async () => {
        let xml = B.xml;
        if (!xml) {
          const previous = state.t1;
          let r;
          if (B.audioFile && previous?.file === B.audioFile && previous.beatMul === 1 && previous.flat && Number.isFinite(previous.b0)) {
            r = { song: previous.flat, b0: previous.b0 };
          } else {
            const mono = await DSP.resampleMono(B.buf, 22050);
            const v11 = await DSP.resampleArray(mono, 22050, 11025);
            DSP.highpass(v11, 11025, 85);
            const pt = await DSP.yinPitch(v11, 11025, 128, f => {
              if (state.t3 === S) box.textContent = '악보 준비 중 · ' + Math.round(f * 100) + '%';
            }, { fmin: 80, fmax: 800 });
            let notes = DSP.segmentNotes(pt, { gate: .12, range: 12 }).notes;
            if (B.syls?.length) {
              notes = Score.splitForSyllables(notes, B.syls);
              Score.alignSyllables(notes, B.syls);
            }
            const H = { ...B.H, musicEnd: B.buf.duration };
            r = buildSong(H, notes, B.title, 1, !!B.syls?.length);
          }
          const offset = Math.max(0, Math.round((B.H.phase % B.H.meter - r.b0) / B.H.meter));
          B.bars.forEach((b,i) => { b.pm = i + offset + 1; });
          xml = Score.toMusicXML({ ...r.song, nBars: Math.max(r.song.nBars, B.bars.length + offset) });
          S.xml = xml;
        }
        if (state.t3 !== S) return;
        scoreCtl = await renderScore3(xml, B.bars, tSeek => S.seek?.(tSeek), B.H.bpm);
        if (state.t3 !== S) return;
        scoreReady = true;
        scoreCtl.setKeyTempo(S.semi, S.tempo);
        await scoreCtl.ensure();
        show(pos);
      })().catch(e => {
        if (state.t3 === S) box.textContent = '악보 준비 실패: ' + e.message + ' · 악보 진행바를 다시 누르세요.';
      }).finally(() => { scorePending = null; });
      return scorePending;
    };
"""+doc[end:]
    # Reset score overlays and preserve the selected display across songs.
    replace("    $('r3').style.display = ''; setUI(); show(0);",
            """    $('k3scoreBox').textContent = ''; $('k3mhl').style.display = $('k3playhead').style.display = 'none';
    $('r3').style.display = ''; setUI(); show(0);
    if (document.querySelector('#r3 .kara.scoremode')) ensureScore3();""")
    # Show a usable local staff immediately, then enhance via OSMD if available.
    start=doc.index('    const ensure = async (force = false) => {',doc.index('  async function renderScore3('))
    doc=doc[:start]+"""    function renderLocalStaff(x2) {
      const xmlDoc = new DOMParser().parseFromString(x2, 'application/xml');
      const measures = [...(xmlDoc.querySelector('part')?.querySelectorAll('measure') || [])];
      if (!measures.length) throw Error('악보 마디가 없어요.');
      const w = Math.max(220, box.clientWidth || wrap.clientWidth - 20);
      const columns = Math.max(1, Math.min(4, Math.floor(w / 235)));
      const mw = w / columns, rh = 174;
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('width', w); svg.setAttribute('height', Math.ceil(measures.length / columns) * rh);
      svg.setAttribute('viewBox', '0 0 ' + w + ' ' + Math.ceil(measures.length / columns) * rh);
      svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', '간이 오선 악보');
      svg.style.cssText = 'display:block;color:#202733;max-width:100%;background:white';
      const shape = (tag, attrs, text) => {
        const e = document.createElementNS(svg.namespaceURI, tag);
        for (const [k,v] of Object.entries(attrs)) e.setAttribute(k,v);
        if (text != null) e.textContent = text;
        svg.append(e); return e;
      };
      const line = (x1,y1,x2,y2) => shape('line',{x1,y1,x2,y2,stroke:'#202733','stroke-width':1});
      const label = (x,y,value,size=12) => shape('text',{x,y,'font-size':size,fill:'#202733','font-family':'sans-serif'},value);
      const val = (el,sel,def='') => el.querySelector(sel)?.textContent || def;
      let div=4, beats=4, beatType=4, fifths=0;
      mBoxes.length=0;
      measures.forEach((m,i)=>{
        div=+val(m,'attributes > divisions',div)||div;
        beats=+val(m,'time > beats',beats)||beats;
        beatType=+val(m,'time > beat-type',beatType)||beatType;
        fifths=+val(m,'key > fifths',fifths);
        const x=i%columns*mw, y=Math.floor(i/columns)*rh, staff=y+62, bottom=staff+40;
        const start=x+48, right=x+mw-9, span=Math.max(36,right-start);
        label(x+9,y+17,m.getAttribute('number')||String(i+1),11);
        if(i%columns===0)label(x+5,staff+35,'𝄞',38);
        if(i===0)label(x+26,staff+14,beats+'/'+beatType,10);
        else if(i%columns===0&&fifths)label(x+25,staff+14,Math.abs(fifths)+(fifths>0?'♯':'♭'),10);
        for(let l=0;l<5;l++)line(x+5,staff+l*10,right,staff+l*10);
        line(right,staff,right,bottom);
        let t=0, prior=0; const total=beats*4/beatType*div;
        const xpos=q=>start+Math.min(.98,Math.max(0,q/total))*span;
        for(const e of m.children){
          if(e.localName==='backup'){t=Math.max(0,t-(+val(e,'duration',0)));continue;}
          if(e.localName==='forward'){t+=+val(e,'duration',0);continue;}
          if(e.localName==='harmony'){
            const alt=+val(e,'root-alter',0),kind=e.querySelector('kind');
            label(xpos(t+(+val(e,'offset',0))),y+30,val(e,'root-step')+(alt>0?'♯':alt<0?'♭':'')+(kind?.getAttribute('text')||''),12);
            continue;
          }
          if(e.localName!=='note')continue;
          const dur=+val(e,'duration',0), chord=!!e.querySelector('chord'), nx=xpos(chord?prior:t);
          if(!chord){prior=t;t+=dur;}
          const type=val(e,'type',e.querySelector('rest[measure]')?'whole':'quarter');
          if(e.querySelector('rest')){
            const rest={whole:'𝄻',half:'𝄼',quarter:'𝄽',eighth:'𝄾','16th':'𝄿','32nd':'𝅀'}[type]||'𝄽';
            label(nx-6,staff+27,rest,22);continue;
          }
          const step=val(e,'pitch > step'), octave=+val(e,'pitch > octave',4);
          const d='CDEFGAB'.indexOf(step); if(d<0)continue;
          const pitchLine=(octave-4)*7+d-2, ny=bottom-pitchLine*5;
          for(let z=-2;z>=pitchLine;z-=2)line(nx-8,bottom-z*5,nx+8,bottom-z*5);
          for(let z=10;z<=pitchLine;z+=2)line(nx-8,bottom-z*5,nx+8,bottom-z*5);
          const hollow=type==='whole'||type==='half';
          shape('ellipse',{cx:nx,cy:ny,rx:5.5,ry:3.8,fill:hollow?'white':'#202733',stroke:'#202733','stroke-width':1.4,transform:'rotate(-15 '+nx+' '+ny+')'});
          const accidental=val(e,'accidental');
          if(accidental)label(nx-15,ny+4,({sharp:'♯',flat:'♭',natural:'♮'})[accidental]||accidental,14);
          if(type!=='whole'){
            const up=pitchLine<4, sx=nx+(up?5:-5), sy=ny+(up?-28:28);
            line(sx,ny,sx,sy);
            const flags=({eighth:1,'16th':2,'32nd':3,'64th':4})[type]||0;
            for(let f=0;f<flags;f++)shape('path',{d:'M '+sx+' '+(sy+(up?6:-6)*f)+' q 10 '+(up?9:-9)+' 6 '+(up?17:-17),stroke:'#202733','stroke-width':1.5,fill:'none'});
          }
          if(e.querySelector('dot'))shape('circle',{cx:nx+9,cy:ny,r:1.6,fill:'#202733'});
          const lyric=val(e,'lyric > text');if(lyric)label(nx-5,y+146,lyric,11);
        }
        mBoxes.push({x,y:y+36,w:mw-6,h:120});
      });
      box.replaceChildren(svg);
      box.dataset.renderer='local';
      if(lastBi>=0)ctl.update(lastBi,lastT);
    }
"""+doc[start:]
    replace("""        await loadScript('https://cdn.jsdelivr.net/npm/opensheetmusicdisplay@1.9.0/build/opensheetmusicdisplay.min.js');
        box.innerHTML = '';""","""        const localXml = transposeMusicXML(xml, curSemi, curTempo, baseBpm);
        renderLocalStaff(localXml);
        renderedSemi = curSemi; renderedTempo = curTempo;
        // Leave the local staff on screen while the optional full renderer loads.
        if (typeof opensheetmusicdisplay === 'undefined') {
          if (osmdUnavailable) return;
          try {
            await Promise.race([loadScript('https://cdn.jsdelivr.net/npm/opensheetmusicdisplay@1.9.0/build/opensheetmusicdisplay.min.js'),
              new Promise((_,reject)=>setTimeout(()=>reject(Error('악보 엔진 연결 시간 초과')),5000))]);
          } catch { osmdUnavailable=true; return; }
        }
        const fallback = box.firstChild;
        box.innerHTML = '';""")
    # A return inside try must still clear rendering. Restore local rendering
    # if OSMD fails; always run pending handling.
    replace("""      } catch (e) { box.innerHTML = `<div class="note bad">악보 그리기 실패: ${esc4(e.message)}</div>`; }
      rendering = false;
      if (pending) ensure(true);""","""      } catch (e) {
        try { renderLocalStaff(transposeMusicXML(xml, curSemi, curTempo, baseBpm)); }
        catch { box.textContent = '악보 그리기 실패: ' + e.message; }
      } finally {
        rendering = false;
        if (pending) ensure(true);
      }""")
    # The existing full renderer can load asynchronously after the instant
    # local view, but the local view must remain usable if offline.
    replace("        const fallback = box.firstChild;\n        box.innerHTML = '';","        box.innerHTML = '';")
    replace("        osmd3.render();\n        const scale", "        osmd3.render(); box.dataset.renderer='osmd';\n        const scale")
    # The estimated score can contain a pickup measure preceding the first
    # analyzed downbeat. Seek to the nearest mapped playable bar in that case.
    replace("""        const target = bars.find(b => (b.pm ? b.pm - 1 : (parseInt(b.label, 10) || b.n) - 1) === pmIdx);
        if (target) onSeek(target.t0);""","""        const printed = b => (b.pm ? b.pm - 1 : (parseInt(b.label, 10) || b.n) - 1);
        const target = bars.find(b => printed(b) === pmIdx) ||
          bars.reduce((best,b)=>!best||Math.abs(printed(b)-pmIdx)<Math.abs(printed(best)-pmIdx)?b:best,null);
        if (target) onSeek(target.t0);""")
    # Recalculate score geometry when the user changes the panel width.
    replace("if (!force && renderedSemi === curSemi && renderedTempo === curTempo) return;",
            "if (!force && renderedSemi === curSemi && renderedTempo === curTempo && renderedWidth === wrap.clientWidth) return;")
    replace("let curSemi = 0, curTempo = 1, renderedSemi = null, renderedTempo = null, rendering = false, pending = false;",
            "let curSemi = 0, curTempo = 1, renderedSemi = null, renderedTempo = null, renderedWidth = 0, rendering = false, pending = false, osmdUnavailable = false;")
    replace("        const localXml = transposeMusicXML(xml, curSemi, curTempo, baseBpm);",
            "        renderedWidth = wrap.clientWidth;\n        const localXml = transposeMusicXML(xml, curSemi, curTempo, baseBpm);")
    return doc

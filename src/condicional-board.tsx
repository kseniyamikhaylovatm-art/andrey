import {useEffect,useLayoutEffect,useRef,useState,type PointerEvent} from 'react';
import {Button,Panel} from './ui';
import './condicional-board.css';

const sections=[
  {id:3,label:'Формы глаголов',x:26,y:48},
  {id:6,label:'Советы',x:53,y:20},
  {id:9,label:'Миллион евро',x:80,y:41},
  {id:10,label:'Пробковая доска',x:80,y:76},
] as const;
type Section=(typeof sections)[number];

const verbForms=[
  ['poder','podrías'],['ir','iría'],['ponerse','me pondría'],['decir','dirías'],
  ['tener','tendrías'],['valer','valdría'],['quedarse','se quedaría'],['llamar','llamaría'],
  ['venir','vendrías'],['poner','pondría'],['decir','diría'],['hacer','haría'],
  ['deber','deberías'],['regalar','regalaría'],['tomarse','me tomaría'],
  ['gustar','gustaría'],['ser','serían'],
];
const millionForms=[
  ['muchas cosas','haría'],['una casa','compraría'],['un lugar','elegiría'],
  ['juntos','decoraríamos'],['parte del dinero','usaría'],['a varios países','iría'],
  ['una experiencia','sería'],['a algunos amigos','invitaría'],['a organizaciones','donaría'],
  ['sentir muy bien','haría'],['contribuir','podría'],['en mi educación','invertiría'],
  ['algo que me apasione','estudiaría'],['muchas puertas','abriría'],
  ['el dinero que me quedara','ahorraría'],['un respaldo','tendría'],
];
const advice=[
  ['No tengo seguidores en Instagram.','Crearía contenido interesante y atractivo para mi audiencia.'],
  ['Quiero perder peso.','Consultaría a un nutricionista.'],
  ['No puedo dormir bien.','Crearía una rutina de sueño y evitaría las pantallas antes de acostarme.'],
  ['Quiero ser una bloguera reconocida.','Elegiría un tema que me apasione y planificaría contenido de calidad.'],
  ['Mi profesora me odia.','Hablaría con ella para aclarar cualquier malentendido.'],
  ['No tengo amigos.','Me uniría a grupos o actividades que me interesen.'],
  ['Soy adicto al móvil.','Establecería tiempos específicos sin el móvil.'],
];
const adviceOrder=[5,6,4,2,1,0,3];
const normalize=(value:string)=>value.trim().normalize('NFC').toLocaleLowerCase('es').replace(/\s+/g,' ');

// The rectangles follow the blanks in the original Miro export.
const verbBlanks=[
  [244,118,110],[704,140,87],[378,174,103],[477,195,91],[234,213,122],
  [436,233,165],[525,251,113],[211,291,117],[138,312,124],[199,351,109],
  [270,371,111],[303,393,77],[394,431,119],[828,447,108],[637,468,88],
  [238,491,72],[500,507,123],
];
const millionBlanks=[
  [460,64,183],[24,108,197],[605,108,154],[780,151,226],
  [170,288,167],[754,288,169],[242,345,154],[957,345,240],
  [543,512,212],[24,602,156],[433,602,211],[159,737,211],
  [637,737,210],[745,782,211],[194,916,226],[891,916,269],
];
const exercises=[
  {id:3,forms:verbForms,blanks:verbBlanks,crop:[455,475,475,195,542]},
  {id:9,forms:millionForms,blanks:millionBlanks,crop:[1425,404,343,296,1139]},
];
type AnswerMap=Record<string,string>;

function Advice(){
  const [selected,setSelected]=useState<number>();
  const [matches,setMatches]=useState<Record<number,number>>({});
  const [checked,setChecked]=useState(false);
  function match(target:number,source:number){
    setMatches(previous=>{
      const next={...previous};
      for(const key of Object.keys(next))if(next[Number(key)]===source)delete next[Number(key)];
      next[target]=source;
      return next;
    });
    setSelected(undefined);
    setChecked(false);
  }
  return <>
    <p>Перетащите совет к ситуации или нажмите сначала на совет, затем на ситуацию.</p>
    <div className="board-matches" lang="es">
      <div>{adviceOrder.map(index=><button type="button" className="board-advice" aria-pressed={selected===index}
        key={index} draggable onDragStart={event=>event.dataTransfer.setData('application/x-mi-advice',String(index))}
        onClick={()=>setSelected(selected===index?undefined:index)}>{advice[index][1]}</button>)}</div>
      <div>{advice.map(([scenario],index)=><button type="button" className="board-advice" key={scenario}
        onDragOver={event=>event.preventDefault()} onDrop={event=>{
          event.preventDefault();
          const source=event.dataTransfer.getData('application/x-mi-advice');
          if(/^[0-6]$/.test(source))match(index,Number(source));
        }} onClick={()=>{if(selected!==undefined)match(index,selected);}}>
        <strong>{scenario}</strong>
        {matches[index]!==undefined&&<span>{advice[matches[index]][1]}</span>}
        {checked&&matches[index]!==undefined&&<span className={matches[index]===index?'board-correct':'board-incorrect'}>
          {matches[index]===index?'Верно':'Попробуйте ещё'}</span>}
      </button>)}</div>
    </div>
    <Button onClick={()=>setChecked(true)} disabled={!Object.keys(matches).length}>Проверить пары</Button>
  </>;
}

type Note={id:string;x:number;y:number;text:string;image?:string};
export function CondicionalBoard({back}:{back:()=>void}){
  const [imageState,setImageState]=useState<'loading'|'ready'|'error'>('loading');
  const [imageAttempt,setImageAttempt]=useState(0);
  const [zoom,setZoom]=useState(1);
  const [section,setSection]=useState<Section>();
  const [focusRequest,setFocusRequest]=useState(0);
  const [answers,setAnswers]=useState<AnswerMap>({});
  const [checkedForms,setCheckedForms]=useState<Record<number,boolean>>({});
  const [notes,setNotes]=useState<Note[]>([]);
  const [noteImages,setNoteImages]=useState<Record<string,Blob>>({});
  const [imageUrls,setImageUrls]=useState<Record<string,string>>({});
  const viewport=useRef<HTMLDivElement>(null);
  const sheet=useRef<HTMLDivElement>(null);
  const cork=useRef<HTMLDivElement>(null);
  const noteSequence=useRef(0);
  const movement=useRef<{id:number;note?:string;x:number;y:number;left:number;top:number}>(undefined);
  useEffect(()=>{
    const next=Object.fromEntries(Object.entries(noteImages).map(([id,file])=>[id,URL.createObjectURL(file)]));
    setImageUrls(next);
    return()=>Object.values(next).forEach(URL.revokeObjectURL);
  },[noteImages]);
  function focusSection(next:Section){
    setSection(next);
    const narrow=(viewport.current?.clientWidth||0)<700;
    const minimum=next.id===3||next.id===9?(narrow?7:3):(narrow?3:2);
    if(zoom<minimum)setZoom(minimum);
    setFocusRequest(value=>value+1);
  }
  useLayoutEffect(()=>{
    const view=viewport.current;
    const board=sheet.current;
    if(!view||!board||!section)return;
    view.scrollTo({
      left:(section.x-1.6)*board.clientWidth/100,
      top:(section.y-1)*board.clientHeight/100,
      behavior:'instant',
    });
  },[focusRequest,section]);
  function addNote(image?:File){
    const id=String(++noteSequence.current);
    setNotes(previous=>[...previous,{id,text:'',image:image?.name,x:5+(previous.length%5)*8,y:8+(previous.length%5)*9}]);
    if(image)setNoteImages(previous=>({...previous,[id]:image}));
  }
  function removeNote(id:string){
    setNotes(previous=>previous.filter(note=>note.id!==id));
    setNoteImages(previous=>{
      const next={...previous};
      delete next[id];
      return next;
    });
  }
  function startMove(event:PointerEvent<HTMLElement>,note?:Note){
    if(event.button!==0)return;
    const view=viewport.current;
    if(!view)return;
    movement.current={id:event.pointerId,note:note?.id,x:event.clientX,y:event.clientY,
      left:note?.x??view.scrollLeft,top:note?.y??view.scrollTop};
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function move(event:PointerEvent<HTMLElement>){
    const drag=movement.current;
    if(!drag||drag.id!==event.pointerId)return;
    const dx=event.clientX-drag.x,dy=event.clientY-drag.y;
    if(drag.note&&cork.current){
      const {clientWidth,clientHeight}=cork.current;
      const x=Math.min(75,Math.max(0,drag.left+dx/clientWidth*100));
      const y=Math.min(65,Math.max(0,drag.top+dy/clientHeight*100));
      setNotes(previous=>previous.map(note=>note.id===drag.note?{...note,x,y}:note));
    }else if(viewport.current){
      viewport.current.scrollLeft=drag.left-dx;
      viewport.current.scrollTop=drag.top-dy;
    }
  }
  function stopMove(){movement.current=undefined;}
  return <Panel className="condicional-board">
    <div className="board-toolbar"><h2 lang="es">Condicional simple</h2>{back&&<Button secondary onClick={back}>К списку уроков</Button>}</div>
    {imageState==='loading'&&<p role="status">Открываем доску…</p>}
    {imageState==='error'&&<div className="board-toolbar">
      <span role="alert">Не удалось загрузить доску.</span>
      <Button secondary onClick={()=>{setImageState('loading');setImageAttempt(value=>value+1);}}>Попробовать ещё раз</Button>
    </div>}
    <div hidden={imageState!=='ready'}>
      <div className="board-toolbar" aria-label="Управление доской">
        {sections.map(item=><Button secondary key={item.id} onClick={()=>focusSection(item)}>{item.id}. {item.label}</Button>)}
        <div className="board-zoom">
          <button type="button" aria-label="Уменьшить доску" disabled={zoom<=1} onClick={()=>setZoom(value=>Math.max(1,value-.5))}>−</button>
          <button type="button" aria-label="Показать всю доску" onClick={()=>{setSection(undefined);setZoom(1);viewport.current?.scrollTo(0,0);}}>{zoom*100}%</button>
          <button type="button" aria-label="Увеличить доску" disabled={zoom>=8} onClick={()=>setZoom(value=>Math.min(8,value+.5))}>+</button>
        </div>
      </div>
        {section&&exercises.some(exercise=>exercise.id===section.id)&&<div className="board-toolbar">
          <Button disabled={!Object.entries(answers).some(([key,value])=>key.startsWith(section.id+':')&&value.trim())}
            onClick={()=>setCheckedForms(previous=>({...previous,[section.id]:true}))}>Проверить ответы</Button>
          {checkedForms[section.id]&&<span role="status">Верные ответы подсвечены зелёным. Красные можно исправить.</span>}
        </div>}
        {section?.id===10&&<div className="board-toolbar">
          <Button onClick={()=>addNote()}>Добавить заметку</Button>
          <label className="board-file">Добавить картинку<input type="file" accept="image/png,image/jpeg,image/webp,image/gif"
            onChange={event=>{const file=event.target.files?.[0];if(file)addNote(file);event.target.value='';}}/></label>
        </div>}
      <div className="board-viewport" ref={viewport}>
        <div className="board-sheet" ref={sheet} style={{width:`${zoom*100}%`,aspectRatio:'8003/4497'}}>
          <img className="board-background" key={imageAttempt} src={'/api/ready-lessons/condicional/board?attempt='+imageAttempt}
            onLoad={()=>setImageState('ready')} onError={()=>setImageState('error')} alt="Оригинальная цветная доска Condicional simple"
            draggable={false} onPointerDown={event=>startMove(event)} onPointerMove={move}
            onPointerUp={stopMove} onLostPointerCapture={stopMove}/>
          {sections.map(item=><button type="button" className="board-pin" aria-label={`Задание ${item.id}. ${item.label}`}
            key={item.id} style={{left:`${item.x}%`,top:`${item.y}%`}} onClick={()=>focusSection(item)}>{item.id}</button>)}
          {exercises.filter(exercise=>exercise.id===section?.id).flatMap(({id,forms,blanks,crop})=>{
            const [cropX,cropY,cropWidth,cropHeight,imageHeight]=crop;
            return forms.map(([hint,answer],index)=>{
              const [x,y,width]=blanks[index];
              const key=id+':'+index;
              const value=answers[key]||'';
              const correct=normalize(value)===answer;
              const result=checkedForms[id]&&value.trim()?(correct?'Верно':'Попробуйте ещё'):undefined;
              return <input key={key} className="board-blank" data-result={result}
                style={{left:`${(cropX+x*cropWidth/1320)/18}%`,top:`${(cropY+y*cropHeight/imageHeight)/10.11}%`,
                  width:`${width*cropWidth/1320/18}%`,height:`${(id===3?21:34)*cropHeight/imageHeight/10.11}%`,
                  fontSize:`clamp(7px, ${.35*zoom}cqw, 26px)`}}
                aria-label={`${index+1}. ${hint}${result?', '+result:''}`} title={result}
                lang="es" value={value}
                onChange={event=>{
                  setAnswers(previous=>({...previous,[key]:event.target.value}));
                  setCheckedForms(previous=>({...previous,[id]:false}));
                }} autoComplete="off" maxLength={70}/>;
            });
          })}
          <div className="board-cork" ref={cork}>
            {notes.map(note=><div className="board-note" key={note.id} style={{left:`${note.x}%`,top:`${note.y}%`}}>
              <div className="board-note-actions"><button type="button" aria-label="Передвинуть заметку стрелками"
                onPointerDown={event=>startMove(event,note)} onPointerMove={move}
                onPointerUp={stopMove} onLostPointerCapture={stopMove}
                onKeyDown={event=>{
                  const directions:Record<string,[number,number]>={ArrowLeft:[-3,0],ArrowRight:[3,0],ArrowUp:[0,-3],ArrowDown:[0,3]};
                  const direction=directions[event.key];
                  if(!direction)return;
                  event.preventDefault();
                  setNotes(previous=>previous.map(item=>item.id===note.id?{
                    ...item,x:Math.min(75,Math.max(0,item.x+direction[0])),y:Math.min(65,Math.max(0,item.y+direction[1])),
                  }:item));
                }}>↕</button><button type="button" aria-label="Удалить заметку" onClick={()=>removeNote(note.id)}>×</button></div>
              {note.image?<img src={imageUrls[note.id]} alt={note.image}/>:<textarea aria-label="Текст заметки"
                value={note.text} maxLength={250}
                onChange={event=>setNotes(previous=>previous.map(item=>item.id===note.id?{...item,text:event.target.value}:item))}/>}
            </div>)}
          </div>
        </div>
      </div>
      <div className="board-workspace" hidden={section?.id!==6}>
        <h3>6. Советы</h3>
        <Advice/>
      </div>
    </div>
  </Panel>;
}

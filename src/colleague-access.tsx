import {useEffect,useState} from 'react';
import {api} from './api';
import {Button,Field,Modal} from './ui';

type Colleague={id:string;name:string};

export function ColleagueAccess({close,notify,openStudents}:{close:()=>void;notify:(message:string)=>void;openStudents:(colleague:Colleague)=>void}){
  const [colleagues,setColleagues]=useState<Colleague[]>([]);
  const [name,setName]=useState('');
  const [issued,setIssued]=useState<(Colleague&{code:string})|null>(null);
  const [revoking,setRevoking]=useState<Colleague|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const link=location.origin+'/';
  useEffect(()=>{
    void api<{colleagues:Colleague[]}>('/colleagues')
      .then(result=>setColleagues(result.colleagues))
      .catch(error=>setError((error as Error).message));
  },[]);
  async function copy(){
    try{
      await navigator.clipboard.writeText('Вход в Mi español: '+link+'\nЛичный код: '+issued?.code);
      notify('Ссылка и код скопированы');
    }catch{notify('Скопируйте ссылку и код вручную.');}
  }

  return <Modal title="Доступ коллеги" close={()=>{if(!busy)close();}}>
    {error&&<p role="alert">{error}</p>}
    {issued?<div className="form">
      <p>Передайте ссылку и личный код коллеге. Код показывается один раз.</p>
      <a href={link}>{link}</a>
      <div className="issued-code"><code>{issued.code}</code><Button secondary onClick={()=>void copy()}>Скопировать ссылку и код</Button></div>
      <Button onClick={close}>Готово</Button>
    </div>:revoking?<div className="form">
      <p>Закрыть доступ для {revoking.name}? Код и открытые сеансы коллеги перестанут работать.</p>
      <div className="form-actions">
        <Button disabled={busy} onClick={async()=>{
          setError('');setBusy(true);
          try{
            await api('/colleagues/'+revoking.id,undefined,'DELETE');
            setColleagues(current=>current.filter(item=>item.id!==revoking.id));
            setRevoking(null);
          }catch(error){setError((error as Error).message);}finally{setBusy(false);}
        }}>Закрыть доступ</Button>
        <Button secondary disabled={busy} onClick={()=>setRevoking(null)}>Отмена</Button>
      </div>
    </div>:<>
      <p>Коллега увидит своих учеников и сможет просматривать их оплаты.</p>
      <form className="form" onSubmit={async event=>{
        event.preventDefault();setError('');setBusy(true);
        try{
          const result=await api<Colleague&{code:string}>('/colleagues',{name});
          setColleagues(current=>[...current,{id:result.id,name:result.name}]);
          setIssued(result);
        }catch(error){setError((error as Error).message);}finally{setBusy(false);}
      }}>
        <Field label="Имя коллеги"><input value={name} onChange={event=>setName(event.target.value)} required maxLength={120}/></Field>
        <Button type="submit" disabled={busy||!name.trim()}>Создать код</Button>
      </form>
      {colleagues.map(colleague=><div className="list-row" key={colleague.id}>
        <strong>{colleague.name}</strong><div className="form-actions"><Button secondary onClick={()=>openStudents(colleague)}>Ученики коллеги</Button><Button secondary onClick={()=>setRevoking(colleague)}>Отозвать доступ</Button></div>
      </div>)}
    </>}
  </Modal>;
}

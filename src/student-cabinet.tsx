import {Attendance} from './attendance';
import {useApp} from './context';
import {DiagnosticsPage} from './diagnostics';
import {readRoute} from './navigation';
import {ProgressPage} from './overview';
import {PhraseProgress} from './phrase-progress';
import {PracticeProgress} from './practice-progress-view';
import {SectionTitle} from './ui';

export function StudentCabinet(){
  const {meta}=useApp();
  const diagnostic=readRoute().tab==='diagnostics'&&meta.diagnostics;
  return <>
    <SectionTitle eyebrow="" title="Кабинет ученика"/>
    {meta.diagnostics&&<nav aria-label="Разделы кабинета ученика" className="pills student-cabinet-navigation">
      <a href="#progress" className={!diagnostic?'active':''} aria-current={!diagnostic?'page':undefined}>Прогресс</a>
      <a href="#diagnostics" className={diagnostic?'active':''} aria-current={diagnostic?'page':undefined}>Диагностика</a>
    </nav>}
    {diagnostic?<DiagnosticsPage/>:<>
      <ProgressPage embedded/>
      <PracticeProgress/>
      <PhraseProgress/>
      <Attendance/>
    </>}
  </>;
}

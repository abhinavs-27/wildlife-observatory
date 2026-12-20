import { Regulars } from "@/components/HomeSections";
import Woodland from "@/components/Woodland";
import Offline from "@/components/Offline";
import { edge, type SpeciesSummary } from "@/lib/api";
export const dynamic="force-dynamic";

export default async function Species(){
  const all=await edge<SpeciesSummary[]>("/api/species").catch(()=>null);
  if(!all) return <Offline/>;
  return <>
    <div className="mast"><Woodland/><div><h1>Species</h1><p>Animals seen in your yard</p></div></div>
    {all.length ? <section className="guide directory"><Regulars species={all}/></section> :
      <p>Species will appear here as visits are identified.</p>}
  </>;
}

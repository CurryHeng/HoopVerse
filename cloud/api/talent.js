import rules from './rules.json' with {type:'json'}
export function fail(message,status=400){ throw Object.assign(Error(message),{http:status}) }
export function field(s,n=80){
  if(s==null)return ''
  if(typeof s!=='string'||s.length>n||/[<>\x00-\x1f]/.test(s)) fail('文字格式或长度不正确')
  return s.trim()
}
export function profile(input) {
  function num(k,min,max,fallback){
    const v=input[k]
    if(v==null && fallback!==undefined)return fallback
    if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max)fail('身体数据不在有效范围')
    return v
  }
  const position=input.position || null
  if(position && !['PG','SG','SF','PF','C'].includes(position))fail('位置无效')
  let s=input.playStyle??[]
  if(typeof s==='string')s=s.split(/[,，]/)
  if(!Array.isArray(s)||s.length>20)fail('打法无效')
  return {nickname:field(input.nickname,40)||'匿名球员',position,playStyle:s.map(k=>field(k,30)),
    height:num('height',100,260),weight:num('weight',30,250),armSpan:num('armSpan',100,300,null),
    verticalJump:num('verticalJump',0,150,65),runningJump:num('runningJump',0,180,80)}
}
export function analyze(p){
  const styles=Object.entries(rules.PLAY_STYLE_KEYWORDS).filter(([,words])=>
    p.playStyle.some(s=>words.some(w=>s.toLowerCase().includes(w)))).map(([k])=>k)
  if(!styles.length)styles.push('全能')
  const fit=(v,[lo,hi],k)=>Math.max(0,100-Math.max(0,lo-v,v-hi)*k)
  const jump=(v,[lo,hi])=>v>=lo&&v<=hi?100:Math.max(0,100-2*Math.abs(v-(lo+hi)/2))
  const w=rules.SCORING_WEIGHTS
  const ranked=rules.STAR_TEMPLATES_ACTIVE.map(star=>{
    const common=styles.filter(k=>star.play_style.includes(k)).length
    const style=100*common/new Set([...styles,...star.play_style]).size
    const score=w.height*fit(p.height,star.height_range,2)+w.weight*fit(p.weight,star.weight_range,3)
      +w.vertical_jump*jump(p.verticalJump,star.vertical_jump)+w.running_jump*jump(p.runningJump,star.running_jump)
      +w.play_style_match*style
    return {...star,score}
  }).sort((a,b)=>b.score-a.score)
  const best=ranked[0]
  const fun=rules.STAR_TEMPLATES_FUN[styles.includes('投射')?1:styles.includes('防守')?0:styles.includes('运球')?3:2]
  const scores={},comments={}
  for(const [k,v] of Object.entries(best.scores)) {
    const n=Math.min(99,Math.floor(v*(0.8+0.2*(p.verticalJump/80+p.runningJump/100))))
    scores[k]=n
    comments[k]=rules.TALENT_COMMENTS[k][n>=85?'high':n>=60?'mid':'low']
  }
  const totalScore=Number((Object.values(scores).reduce((s,n)=>s+n,0)/5).toFixed(1))
  comments.overall='综合评分 '+totalScore+'，继续加油！'
  const card=({name,nickname,description})=>({name,nickname,description})
  return {matchedStar:best.name,matchedStarActive:{...card(best),matchScore:+best.score.toFixed(1)},
    matchedStarFun:card(fun),scores,comments,totalScore,aiReport:null,aiStatus:{available:false,message:'本次未启用 AI 解读'}}
}

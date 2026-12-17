import {rest} from './store.js'
import {profile,analyze,fail} from './talent.js'
import {report} from './coach.js'

const rankView=r=>{
  const {nickname,height,weight,position}=r.ball_user_profiles
  return {userId:r.user_id,totalScore:r.total_score,createdAt:r.created_at,nickname,height,weight,position}
}
const talent=r=>({scores:r.scores,matchedStar:r.matched_star,matchedStarActive:r.matched_star_active,
  matchedStarFun:r.matched_star_fun,comments:r.comments,aiReport:r.ai_report,createdAt:r.created_at})
export function reports(api,requireUser,limiter){
  api.post('/analyze',requireUser,limiter,async(req,res)=>{
    const p=profile(req.body||{}),result=analyze(p)
    if(req.body.useAI!==false) {
      result.aiStatus.message='AI 暂不可用，已保留规则评分'
      await report(p,result).catch(()=>{})
    }
    const userId=await rest('rpc/ball_analyze','POST',{uid:req.user.id,profile:p,result})
    res.json({success:true,userId,result})
  })
  const ranking='ball_rankings?select=*,ball_user_profiles(nickname,height,weight,position)&order=total_score.desc,id.desc'
  api.get('/rankings',async(req,res)=>{
    const limit=Math.max(1,Math.min(100,parseInt(req.query.limit)||10))
    const data=(await rest(ranking+'&limit='+limit)).map((r,i)=>({...rankView(r),rank:i+1}))
    res.json({success:true,data})
  })
  api.get('/rankings/lineup',async(req,res)=>{
    const data=await Promise.all(['PG','SG','SF','PF','C'].map(async pos=>{
      const [r]=await rest(ranking.replace('profiles(','profiles!inner(')+'&ball_user_profiles.position=eq.'+pos+'&limit=1')
      return r&&rankView(r)
    }))
    res.json({success:true,data:data.filter(Boolean)})
  })
  api.get('/user/:id',async(req,res)=>{
    const [r]=await rest('ball_user_profiles?select=*,ball_talent_scores(*),ball_rankings(total_score)&id=eq.'+req.params.id)
    if(!r)fail('记录不存在',404)
    const user={id:r.id,nickname:r.nickname,height:r.height,weight:r.weight,position:r.position,
      armSpan:r.arm_span,verticalJump:r.vertical_jump,runningJump:r.running_jump,playStyle:r.play_style}
    res.json({success:true,data:{user,talent:{...talent(r.ball_talent_scores),totalScore:r.ball_rankings.total_score}}})
  })
  api.get('/history/:id',async(req,res)=>{
    const rows=await rest('ball_talent_scores?user_id=eq.'+req.params.id)
    res.json({success:true,data:rows.map(talent)})
  })
  api.get('/users',async(req,res)=>res.json({success:true,data:await rest('ball_user_profiles?select=id,nickname,position,height,weight')}))
  api.get('/admin/analyzes',async(req,res)=>{
    const rows=await rest('ball_talent_scores?select=id,matched_star,created_at,ball_user_profiles(ball_users(username),ball_rankings(total_score))&order=id.desc')
    res.json({success:true,analyzes:rows.map(r=>({id:r.id,matchedStar:r.matched_star,createdAt:r.created_at,
      username:r.ball_user_profiles.ball_users?.username,totalScore:r.ball_user_profiles.ball_rankings?.total_score}))})
  })
  api.delete('/admin/analyze/:id',async(req,res)=>{
    const [r]=await rest('ball_talent_scores?select=user_id&id=eq.'+req.params.id)
    if(!r)fail('记录不存在',404)
    await rest('ball_user_profiles?id=eq.'+r.user_id,'DELETE')
    res.json({success:true})
  })
}

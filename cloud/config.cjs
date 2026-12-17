// Run the CLI with BALL_SERVICE_KEY in process memory. Never commit credentials.
const envId = 'basketball-d2gqfnno6445cd25f'
const envVariables = { BASKETBALL_ENV: envId }
if (process.env.BALL_GITHUB_TOKEN) envVariables.BALL_GITHUB_TOKEN = process.env.BALL_GITHUB_TOKEN
if (process.env.BALL_SERVICE_KEY) envVariables.CLOUDBASE_APIKEY = process.env.BALL_SERVICE_KEY
if (process.env.AI_BASE_URL?.startsWith('https://') && process.env.AI_API_KEY && process.env.AI_MODEL) {
  for(const k of ['AI_BASE_URL','AI_API_KEY','AI_MODEL']) envVariables[k]=process.env[k]
}
module.exports = {
  envId, functionRoot:'cloud',
  functions:[{
    name:'basketball-api', dir:'api', runtime:'Nodejs24.11',memorySize:1024,timeout:60, type:'HTTP',
    installDependency:false,ignore:['.git','.env','**/.env','**/*.db'], envVariables
  }]
}

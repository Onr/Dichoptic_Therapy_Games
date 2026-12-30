// Source-executed checks for independent example/choice eye assignment.
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../test/garden/index.html'),'utf8');
const start=source.indexOf('function clueEye(');
const end=source.indexOf('function setReverseReference(',start);
if(start<0||end<0)throw Error('Eye assignment helper missing');
const f=vm.runInNewContext(source.slice(start,end)+';clueEye',{reverseReference:true});
describe('Garden binocular eye assignment',()=>{
  test('example stays shape left and stripes right',()=>{
    for(const reverse of [true,false]){
      expect(f('shape',true,'stereo',reverse)).toBe('left');
      expect(f('stripe',true,'stereo',reverse)).toBe('right');
    }
  });
  test('choices reverse only when enabled',()=>{
    expect(f('shape',false,'stereo',true)).toBe('right');
    expect(f('stripe',false,'stereo',true)).toBe('left');
    expect(f('shape',false,'stereo',false)).toBe('left');
    expect(f('stripe',false,'stereo',false)).toBe('right');
  });
  test('the optical and neutral modes keep original assignments',()=>{
    for(const mode of ['neutral','rg','rb'])for(const example of [true,false]){
      expect(f('shape',example,mode,true)).toBe('left');
      expect(f('stripe',example,mode,true)).toBe('right');
    }
  });
});

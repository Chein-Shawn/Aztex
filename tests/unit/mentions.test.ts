import {boldMentions,matchingMembers,mentionBefore,mentioned} from '../../src/components/chat/mentions';
test('an @ starts a list only at the start of a word',()=>{
  expect(mentionBefore('hi @an',6)).toEqual({from:3,query:'an'});expect(mentionBefore('@',1)).toEqual({from:0,query:''});expect(mentionBefore('請看，@li',6)).toEqual({from:3,query:'li'});
  expect(mentionBefore('mail me@home',12)).toBeUndefined();expect(mentionBefore('@ann done',9)).toBeUndefined();
});
test('people whose name starts with the letters come first',()=>expect(matchingMembers(['joann','anna','Bob'],'an')).toEqual(['anna','joann']));
test('only members count, whatever the spelling, and longer names are not cut',()=>{
  expect(mentioned('@Ann-Lee and @bob, not @ann or a@bob.org',['ann-lee','bob','zed'])).toEqual(['ann-lee','bob']);
  expect(boldMentions('@bob @bobby me@bob',['bob'])).toBe('**@bob** @bobby me@bob');
});

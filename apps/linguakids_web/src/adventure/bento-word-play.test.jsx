import {fireEvent,render,screen,within} from '@testing-library/react';
import {expect,it,vi} from 'vitest';
import {BentoWordPlay} from './BentoWordPlay';

vi.mock('../listen-button',()=>({
  ListenButton:({text,language,children,onPlay,...props})=><button {...props} onClick={onPlay} data-text={text} data-language={language}>{children}</button>,
}));

it('plays the supplied English and Filipino words and limits the list to four unique pairs',()=>{
  render(<BentoWordPlay pairs={[
    {en:'school bus',fil:'bus ng paaralan'},{en:'School bus',fil:'bus'},
    {en:'a heavy stone',fil:'mabigat na bato'},{en:'a blue hat',fil:'asul na sumbrero'},
    {en:'a large book',fil:'malaking aklat'},{en:'leaves',fil:'dahon'},
  ]}/>);
  const vault=screen.getByRole('region',{name:'Word Vault'});
  expect(within(vault).getAllByRole('listitem')).toHaveLength(4);
  expect(within(vault).getByRole('button',{name:'Listen in English: school bus'}).dataset.language).toBe('en');
  expect(within(vault).getByRole('button',{name:'Listen in Filipino: bus ng paaralan'}).dataset.text).toBe('bus ng paaralan');
  expect(screen.queryByRole('region',{name:'Letter Tiles'})).toBeNull();
});

it('supports wrong answers, button and keyboard reordering, tile removal and reset',()=>{
  render(<BentoWordPlay pairs={[{en:'bag',fil:'supot'}]}/>);
  const round=screen.getByRole('region',{name:'Letter Tiles'});
  const bank=within(round).getByRole('group',{name:'Shuffled letters'});
  const word=within(round).getByRole('group',{name:'Your word'});
  const tiles=(letter)=>within(bank).getByRole('button',{name:new RegExp(`^Letter ${letter},`)});
  const check=within(round).getByRole('button',{name:'Check my word'});
  const reset=within(round).getByRole('button',{name:'Start over'});

  fireEvent.click(tiles('B'));
  fireEvent.click(tiles('G'));
  fireEvent.click(tiles('A'));
  fireEvent.click(check);
  expect(within(round).getByRole('status').textContent).toBe('Almost! Try the letters in a different order.');
  expect(within(round).queryByRole('button',{name:'Move left'})).toBeNull();
  fireEvent.click(within(round).getByRole('button',{name:'Move letters'}));
  fireEvent.click(within(word).getByRole('button',{name:'Position 3, A'}));
  fireEvent.click(within(round).getByRole('button',{name:'Move left'}));
  fireEvent.click(check);
  const status=within(round).getByRole('status');
  expect(within(status).getByText('You built the word!')).toBeTruthy();
  expect(within(status).getByText('bag')).toBeTruthy();
  expect(within(round).queryByRole('button',{name:'Move left'})).toBeNull();

  fireEvent.keyDown(within(word).getByRole('button',{name:'Position 2, A'}),{key:'ArrowRight'});
  expect(within(word).getByRole('button',{name:'Position 3, A'})).toBeTruthy();
  fireEvent.keyDown(within(word).getByRole('button',{name:'Position 3, A'}),{key:'Delete'});
  expect(check.disabled).toBe(true);
  expect(tiles('A').getAttribute('aria-disabled')).toBe('false');
  fireEvent.click(reset);
  expect(within(word).queryAllByRole('button')).toHaveLength(0);

  fireEvent.click(tiles('B'));
  fireEvent.click(within(word).getByRole('button',{name:'Position 1, B'}));
  expect(within(word).queryAllByRole('button')).toHaveLength(0);
  expect(document.activeElement).toBe(tiles('B'));
});

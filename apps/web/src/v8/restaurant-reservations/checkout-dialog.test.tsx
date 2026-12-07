// @vitest-environment happy-dom
import React from 'react'
import {act,cleanup,fireEvent,render,screen} from '@testing-library/react'
import {afterEach,expect,it,vi} from 'vitest'
import {CheckoutDialog} from './checkout-dialog'
afterEach(cleanup)
it('空欄・小数は保存せず、0円は入力済みの金額として送る',async()=>{
 const save=vi.fn().mockResolvedValue(undefined),close=vi.fn()
 render(<CheckoutDialog description="見本さま・2名" canWrite onClose={close} onSave={save}/> )
 await act(async()=>fireEvent.click(screen.getByRole('button',{name:'退店にする'})))
 expect(save).not.toHaveBeenCalled()
 fireEvent.change(screen.getByRole('textbox'),{target:{value:'1.5'}})
 await act(async()=>fireEvent.click(screen.getByRole('button',{name:'退店にする'})))
 expect(save).not.toHaveBeenCalled()
 fireEvent.change(screen.getByRole('textbox'),{target:{value:'0'}})
 await act(async()=>fireEvent.click(screen.getByRole('button',{name:'退店にする'})))
 expect(save).toHaveBeenCalledWith(0,expect.any(String));expect(close).toHaveBeenCalledTimes(1)
})
it('応答喪失時は金額を保ち、同じ依頼IDで再試行する',async()=>{
 const save=vi.fn().mockRejectedValueOnce(new Error('network')).mockResolvedValue(undefined),close=vi.fn()
 render(<CheckoutDialog description="見本さま" canWrite onClose={close} onSave={save}/> )
 fireEvent.change(screen.getByRole('textbox'),{target:{value:'8600'}})
 await act(async()=>fireEvent.click(screen.getByRole('button',{name:'退店にする'})))
 expect(close).not.toHaveBeenCalled();expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('8600')
 await act(async()=>fireEvent.click(screen.getByRole('button',{name:'退店にする'})))
 expect(save.mock.calls[0]).toEqual(save.mock.calls[1]);expect(close).toHaveBeenCalledTimes(1)
})
it('権限が無くなったら退店を保存しない',async()=>{
 const save=vi.fn(),props={description:'見本さま',canWrite:true,onClose:vi.fn(),onSave:save}
 const view=render(<CheckoutDialog {...props}/>)
 fireEvent.change(screen.getByRole('textbox'),{target:{value:'8600'}})
 view.rerender(<CheckoutDialog {...props} canWrite={false}/>)
 await act(async()=>fireEvent.click(screen.getByRole('button',{name:'退店にする'})))
 expect(save).not.toHaveBeenCalled()
})
it('閉じた窓の保存応答で次の窓を閉じない',async()=>{
 let resolve!:(value:unknown)=>void
 const save=vi.fn(()=>new Promise(done=>{resolve=done})),close=vi.fn()
 const view=render(<CheckoutDialog description="見本さま" canWrite onClose={close} onSave={save}/> )
 fireEvent.change(screen.getByRole('textbox'),{target:{value:'8600'}})
 fireEvent.click(screen.getByRole('button',{name:'退店にする'}))
 view.unmount()
 await act(async()=>resolve(undefined))
 expect(close).not.toHaveBeenCalled()
})

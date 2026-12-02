import CalendarYearDropdown, {CalendarMonthDropdown} from './CalendarYearDropdown'
import {useState} from 'react'
import {DayPicker,useDayPicker,type MonthGridProps} from 'react-day-picker'
import ModalChangeContent from './ModalChangeContent'
import 'react-day-picker/dist/style.css'
const parse=(value?:string)=>value && /^\d{4}-\d{2}-\d{2}$/.test(value)?new Date(Number(value.slice(0,4)),Number(value.slice(5,7))-1,Number(value.slice(8,10)),12):undefined
const dateValue=(date:Date)=>`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`
function MonthGrid(props:MonthGridProps){
  const {months}=useDayPicker(),month=months[0]?.date
  return <ModalChangeContent selectionKey={month?`${month.getFullYear()}-${month.getMonth()}`:''} className="fm-calendar-change"><table {...props}/></ModalChangeContent>
}
export default function DateCalendar({value,min,max,onSelect}:{value:string;min?:string;max?:string;onSelect:(value:string)=>void}){
  const selected=parse(value), start=parse(min), end=parse(max), now=new Date()
  const [month,setMonth]=useState(selected || start || now)
  return <div className="fm-body app-calendar-body"><DayPicker components={{YearsDropdown:CalendarYearDropdown,MonthsDropdown:CalendarMonthDropdown,MonthGrid}} mode="single" month={month} onMonthChange={setMonth} selected={selected} onSelect={date=>{if(date)onSelect(dateValue(date))}} captionLayout="dropdown" startMonth={start || new Date(Math.min(1900,now.getFullYear()-100),0,1)} endMonth={end || new Date(now.getFullYear()+100,11,31)} disabled={date=>Boolean((min && dateValue(date)<min) || (max && dateValue(date)>max))} showOutsideDays autoFocus/></div>
}

import { useRef, useState, type ReactNode } from "react"
import {
  Button as BAButton,
  IconButton as BAIconButton,
  InputField as BAInputField,
  Chip as BAChip,
  Selection as BASelection,
  ProgressBar as BAProgressBar,
  ProgressPie as BAProgressPie,
  ProgressDonut as BAProgressDonut,
  Loader as BALoader,
  Loaders as BALoaders,
  SegmentedChild as BASegmentedChild,
  StepperChild as BAStepperChild,
  SegmentedProgress as BASegmentedProgress,
  Stepper as BAStepper,
  Select as BASelect,
  Dialog as BADialog,
  Header as BAHeader,
  UpdatesDialog as BAUpdatesDialog,
} from "@ba-design-system/react"

export const Field = BAInputField
export const StatusChip = BAChip
export const Choice = BASelection
export const ProgressBar = BAProgressBar
export const ProgressPie = BAProgressPie
export const ProgressDonut = BAProgressDonut
export const Loader = BALoader
export const Loaders = BALoaders
export const SegmentedChild = BASegmentedChild
export const StepperChild = BAStepperChild
export const SegmentedProgress = BASegmentedProgress
export const Stepper = BAStepper

export function Action({ children, id, className, kind = "ghost", size = "small", enabled = true, leadingIcon, title, onClick, ...rest }: { children: ReactNode; id?: string; className?: string; kind?: "primary" | "ghost" | "default"; size?: "small" | "large"; enabled?: boolean; leadingIcon?: string; title?: string; onClick?: () => void; "data-mode"?: string }) {
  return <BAButton id={id} className={className} title={title} onClick={onClick} {...rest} Type={kind === "primary" ? "Primary" : kind === "default" ? "Default" : "Ghost"} Size={size === "large" ? "Large" : "Small"} Enabled={enabled} {...{ "Leading Icon": Boolean(leadingIcon), ...(leadingIcon ? { "leading-icon": leadingIcon } : {}), "Tailing Icon": false }}>{children}</BAButton>
}
export function IconAction({ icon, id, className, kind = "ghost", size = "large", enabled = true, title, onClick }: { icon: string; id?: string; className?: string; kind?: "primary" | "ghost" | "default"; size?: "small" | "large"; enabled?: boolean; title: string; onClick?: () => void }) {
  return <BAIconButton id={id} className={className} title={title} aria-label={title} onClick={onClick} Type={kind === "primary" ? "Primary" : kind === "default" ? "Default" : "Ghost"} Size={size === "small" ? "Small" : "Large"} Enabled={enabled} icon={icon} />
}
export function Surface({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={className} data-ba-component="Surface" data-ba-surface="default">{children}</div>
}
export const Dialog = BADialog
export const AriaSelect = BASelect
export const Header = BAHeader
export const UpdatesDialog = BAUpdatesDialog

export function Select({ id, label, choices, defaultValue }: { id: string; label: string; choices: [string, string][]; defaultValue?: string }) {
  const initial = defaultValue ?? choices[0][0]
  const [value, setValue] = useState(initial)
  const nativeRef = useRef<HTMLSelectElement>(null)
  return <div className="ba-select-bridge">
    <BASelect
      label={label}
      value={value}
      options={choices.map(([val, text]) => ({ value: val, label: text }))}
      onChange={next => {
        setValue(next)
        if (nativeRef.current) {
          nativeRef.current.value = next
          nativeRef.current.dispatchEvent(new Event("change", { bubbles: true }))
        }
      }}
      className="composer-select"
    />
    <select ref={nativeRef} id={id} value={value} onChange={e => setValue(e.target.value)} hidden aria-hidden="true" tabIndex={-1}>
      {choices.map(([val, text]) => <option value={val} key={val}>{text}</option>)}
    </select>
  </div>
}

import { createContext } from 'react'

// Explicit in-page navigation gets a fresh entrance without treating refetches as navigation.
export const MotionEntryContext = createContext<string | number>(0)

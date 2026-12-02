import { Navigate } from 'react-router-dom'
/** Older links now lead to the unified Savings workspace. */
export default function SavingsGoals(){return <Navigate to="/vaults" replace/>}

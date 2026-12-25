import { Component } from 'react'

// Wraps the signed-in app. A login can be rejected while the app is still
// starting (#321), and everything that reads the owner's data then refuses to
// run, by throwing `owner_changed`. The gate is already on its way to the login
// page, so show nothing until it gets there; uncaught, the error would leave a
// blank page for good. Any other error is a real bug and carries on up.
export default class OwnerBoundary extends Component {
  state = { ownerGone: false }

  static getDerivedStateFromError(error) {
    if (error?.code !== 'owner_changed') throw error
    return { ownerGone: true }
  }

  render() {
    return this.state.ownerGone ? null : this.props.children
  }
}

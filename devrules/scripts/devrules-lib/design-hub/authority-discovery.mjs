// Phase 1 supersedes the initial discovery implementation with stable repository
// identity, explicit authority-index support, project-prefixed PRD recognition,
// and the same bounded, content-free public result. Keeping this compatibility
// export means Phase 0 Session planning and Phase 1 Intent compilation bind the
// exact same current project, product, and design authority digests.
export {
  discoverDesignIntentAuthorities as discoverDesignHubAuthorities,
} from './authority-discovery-v2.mjs';

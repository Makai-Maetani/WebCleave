//! # webcleave-core
//!
//! The conversion engine behind WebCleave. It has no UI and no network code, so it
//! can be tested on its own and reused from a CLI later.
//!
//! The flow is deliberately simple and each step is a separate module:
//!
//! 1. [`scan`]    – turn dropped files/folders into a list of [`SourceFile`]s
//! 2. [`plan`]    – decide where every output goes and resolve name clashes
//! 3. [`convert`] – decode one image and encode it as JPEG / PNG / WebP
//! 4. [`engine`]  – run a whole plan in parallel with progress and cancel

pub mod convert;
pub mod engine;
pub mod format;
pub mod install;
pub mod packs;
pub mod plan;
pub mod scan;

pub use convert::{convert_file, ConvertError, ConvertOptions, ConvertOutcome};
pub use engine::{run_batch, BatchOptions, Failure, Progress, Summary};
pub use format::Format;
pub use plan::{
    describe_destination, plan, Collision, JobAction, OutputMode, PlanOptions, PlannedJob,
    SkipReason,
};
pub use scan::{scan_paths, ScanResult, SourceFile};

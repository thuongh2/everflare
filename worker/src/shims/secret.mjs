// Marks fields that may keep their HTML. The machine version uses a random text made at start, which Workers do not allow
// there. A Symbol is as safe: no JSON sent from outside can contain it.
export default Symbol('skipEscape');

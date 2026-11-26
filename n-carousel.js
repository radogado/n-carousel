(function () {
  const SCROLL_END_FALLBACK_MS = 100;

  function bindScrollEnd(el, handler) {
    if ("onscrollend" in window) {
      el.addEventListener("scrollend", handler);
      return () => el.removeEventListener("scrollend", handler);
    }
    let timer = 0;
    const onScroll = () => {
      clearTimeout(timer);
      timer = setTimeout(() => handler({ target: el }), SCROLL_END_FALLBACK_MS);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      clearTimeout(timer);
      el.removeEventListener("scroll", onScroll);
    };
  }

  const ceilingWidth = (el) =>
    Math.ceil(parseFloat(getComputedStyle(el).width));
  const ceilingHeight = (el) =>
    Math.ceil(parseFloat(getComputedStyle(el).height));
  const focusableElements =
    'button, [href], input, select, textarea, details, summary, video, [tabindex]:not([tabindex="-1"])';
  function isElementInViewport(el) {
    let rect = el.getBoundingClientRect();
    return (
      rect.top >= 0 &&
      rect.left >= 0 &&
      rect.bottom <=
        (window.innerHeight ||
          document.documentElement.offsetHeight) /* or $(window).height() */ &&
      rect.right <=
        (window.innerWidth ||
          document.documentElement.offsetWidth) /* or $(window).width() */
    );
  }
  const default_duration = 500;
  const default_interval = 4000;
  const SCROLL_END_ACTION_DELAY_MS = 10;
  const SLIDE_TRANSITION_BUFFER_MS = 200;
  const OVERLAY_GESTURE_DEBOUNCE_MS = 250;
  const MAX_HEIGHT_FALLBACK = 99999;
  const isSafari =
    navigator.userAgent.match(/Safari/) && !navigator.userAgent.match("Chrome");
  const isFirefox = /Firefox\//.test(navigator.userAgent);
  const isEndless = (el) =>
    el.children.length > 2 &&
    el.parentElement.classList.contains("n-carousel--endless");
  const isFullScreen = () => {
    return !!(document.webkitFullscreenElement || document.fullscreenElement);
  };
  const fullscreenWrapper = () =>
    document.fullscreenElement || document.webkitFullscreenElement;
  const exitFullscreen = () => {
    !!document.exitFullscreen
      ? document.exitFullscreen()
      : document.webkitExitFullscreen();
  };
  const getCarousel = (el) => el.closest(".n-carousel");
  const hasFullscreenDescendant = (wrapper) => {
    const fsEl = fullscreenWrapper();
    return !!(wrapper && fsEl && wrapper !== fsEl && wrapper.contains(fsEl));
  };
  const slidingDurationMs = (wrapper) => {
    // data-duration is in seconds. Fallback to default_duration (ms).
    const s =
      wrapper && wrapper.dataset ? parseFloat(wrapper.dataset.duration) : NaN;
    const ms = Number.isFinite(s) ? s * 1000 : default_duration;
    // Small buffer: scrollend timing / resize during transitions can lag slightly.
    return ms + SLIDE_TRANSITION_BUFFER_MS;
  };
  const setSliding = (wrapper) => {
    if (!wrapper || !wrapper.dataset) return;
    // If this carousel contains a fullscreen child, never disable pointer events on it.
    if (hasFullscreenDescendant(wrapper)) {
      clearSliding(wrapper);
      return;
    }
    wrapper.dataset.sliding = true;
    if (wrapper._slidingTimeout) {
      clearTimeout(wrapper._slidingTimeout);
    }
    wrapper._slidingTimeout = setTimeout(() => {
      if (wrapper && wrapper.dataset) {
        clearSliding(wrapper);
      }
    }, slidingDurationMs(wrapper));
  };
  const clearSliding = (wrapper) => {
    if (!wrapper) return;
    if (wrapper.dataset && wrapper.dataset.sliding !== undefined) {
      delete wrapper.dataset.sliding;
    }
    // Defensive: some code paths (or external code) may set the attribute directly.
    // Ensure it's gone even if dataset semantics differ.
    if (wrapper.removeAttribute && wrapper.hasAttribute && wrapper.hasAttribute("data-sliding")) {
      wrapper.removeAttribute("data-sliding");
    }
    if (wrapper.sliding !== undefined) {
      delete wrapper.sliding;
    }
    if (wrapper._slidingTimeout) {
      clearTimeout(wrapper._slidingTimeout);
      wrapper._slidingTimeout = null;
    }
  };
  const isSliding = (wrapper) =>
    !!wrapper &&
    ((wrapper.dataset && wrapper.dataset.sliding !== undefined) ||
      wrapper.sliding === true);
  const isModal = (el) => {
    return getCarousel(el)?.classList.contains("n-carousel--overlay");
  };
  const isVertical = (el) =>
    getCarousel(el)?.matches(".n-carousel--vertical");
  const isAutoHeight = (el) => {
    const carousel = getCarousel(el);
    if (!carousel) return false;
    // Disable auto-height in fullscreen/overlay mode - it should use available height.
    if (isFullScreen() || carousel.classList.contains("n-carousel--overlay")) {
      return false;
    }
    return carousel.matches(".n-carousel--auto-height");
  };
  const isFixedHeightVertical = (el) => isVertical(el) && !isAutoHeight(el);
  const indexControls = (index) => {
    let controls_by_class = index.querySelectorAll(".n-carousel__control");
    return controls_by_class.length > 0
      ? controls_by_class
      : index.querySelectorAll("a, button");
  };
  const setIndexControlActive = (indexParent, activeIndex) => {
    indexControls(indexParent).forEach((control, i) => {
      if (i === activeIndex) {
        control.setAttribute("aria-current", true);
      } else {
        control.removeAttribute("aria-current");
      }
    });
  };
  const supportsSiblingCount =
    typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("order: sibling-count()");
  const getNearestVisualIndex = (content, vert) => {
    const pos = vert ? content.scrollTop : Math.abs(scrollStartX(content));
    const kids = content.children;
    let hasLayout = false;
    for (let i = 0; i < kids.length; i++) {
      if ((vert ? kids[i].offsetTop : kids[i].offsetLeft) > 0) {
        hasLayout = true;
        break;
      }
    }
    if (!hasLayout) return -1;
    let best = 0;
    let min = Infinity;
    for (let i = 0; i < kids.length; i++) {
      const d = Math.abs(pos - (vert ? kids[i].offsetTop : kids[i].offsetLeft));
      if (d < min) {
        min = d;
        best = i;
      }
    }
    return best;
  };
  const syncEndlessOrder = (el, activeSlide, index) => {
    const vert = isVertical(el);
    if (!isEndless(el)) {
      if (el.style.getPropertyValue("--current") !== "" && activeSlide) {
        const before = vert ? activeSlide.offsetTop : activeSlide.offsetLeft;
        el.style.removeProperty("--current");
        const after = vert ? activeSlide.offsetTop : activeSlide.offsetLeft;
        if (after !== before) {
          const prevSnap = el.style.scrollSnapType;
          el.style.scrollSnapType = "none";
          if (vert) el.scrollTop += after - before;
          else el.scrollLeft += after - before;
          el.style.scrollSnapType = prevSnap;
          el._ncIgnoreStaleScrollEnd = true;
          return true;
        }
      } else {
        el.style.removeProperty("--current");
      }
      return false;
    }
    if (!supportsSiblingCount) {
      el.style.setProperty("--children-count", el.children.length);
    }
    const before = vert ? activeSlide.offsetTop : activeSlide.offsetLeft;
    el.style.setProperty("--current", index);
    const after = vert ? activeSlide.offsetTop : activeSlide.offsetLeft;
    if (after !== before) {
      const prevSnap = el.style.scrollSnapType;
      el.style.scrollSnapType = "none";
      if (vert) el.scrollTop += after - before;
      else el.scrollLeft += after - before;
      el.style.scrollSnapType = prevSnap;
      el._ncIgnoreStaleScrollEnd = true;
      return true;
    }
    return false;
  };
  const clearSlidingLocks = (node) => {
    let cur = node;
    while (cur) {
      clearSliding(cur);
      cur = cur.parentNode;
    }
  };
  const hasOverlayDescendant = (el) =>
    !!(el && el.querySelector(":scope .n-carousel--overlay") !== null);
  const scrollEndAction = (carousel) => {
    carousel = carousel.target || carousel;
    const carouselStyle = getComputedStyle(carousel);
    // Calculate which slide we're on
    let index = getScrollEndSlideIndex(carousel, carouselStyle);
    let slide = carousel.children[index];
    if (
      isSliding(carousel.parentNode) ||
      (carousel.dataset.next &&
        parseInt(carousel.dataset.next) !==
          Array.prototype.indexOf.call(carousel.children, slide))
    ) {
      return;
    }
    const wrapper = carousel.parentNode;
    // Also never set data-sliding on an overlay carousel that is currently fullscreen (it must stay clickable).
    const isOverlayInFullscreen =
      wrapper &&
      wrapper.classList &&
      wrapper.classList.contains("n-carousel--overlay") &&
      (wrapper === document.fullscreenElement ||
        wrapper === document.webkitFullscreenElement);
    if (!isOverlayInFullscreen) {
      setSliding(wrapper);
    }
    delete carousel.dataset.next;
    observersOff(carousel);
    let x = carousel.scrollLeft;
    let y = carousel.scrollTop;
    let timeout_function = () => {
      let index = Array.prototype.indexOf.call(carousel.children, slide);
      const el = carousel; // Alias for clarity
      if (isAutoHeight(carousel)) {
        const now = performance.now();
        if (carousel._autoHeightLockUntil && now < carousel._autoHeightLockUntil) {
          observersOn(carousel);
          clearSliding(wrapper);
          return;
        }
        let old_height = Math.round(parseFloat(getComputedStyle(carousel).height));
        let new_height;
        let offset_x = 0;
        let offset_y = 0;
        let lastScrollX = carousel.scrollLeft;
        let lastScrollY = carousel.scrollTop;
        if (isVertical(carousel)) {
          const scroll_offset = carousel.scrollTop;
          const measured = getAutoHeightTarget(carousel, slide);
          new_height = Number.isFinite(measured)
            ? Math.round(measured)
            : old_height;
          if (isModal(carousel) || isFullScreen()) {
            old_height = new_height = carousel.offsetHeight;
          }
          carousel.scrollTop = scroll_offset;
          const visIndex =
            isEndless(carousel) && old_height > 0
              ? Math.round(slide.offsetTop / old_height)
              : index;
          offset_y = visIndex * new_height - carousel.scrollTop;
        } else {
          new_height = Math.round(nextSlideHeight(slide));
          // For horizontal auto-height with peeking, use updateCarousel instead of manual animation
          // because scroll snap and variable slide widths make manual calculation unreliable
          const hasPeeking = parseFloat(carouselStyle.paddingInlineStart) > 0;
          if (hasPeeking) {
            if (old_height !== new_height) {
              carousel.parentNode.style.setProperty("--height", `${new_height}px`);
            }
            carousel._autoHeightLockUntil = now + AUTO_HEIGHT_STABLE_MS;
            setTimeout(
              () => updateCarousel(carousel, true),
              SCROLL_END_ACTION_DELAY_MS + SLIDE_TRANSITION_BUFFER_MS
            );
            return;
          }
          // Without peeking, use the original manual animation approach
          if (!!lastScrollX) {
            // Because RTL auto height landing on first slide creates an infinite intersection observer loop
            scrollTo(carousel, lastScrollX, lastScrollY);
          }
          // Calculate the correct horizontal offset to reach the target slide
          let width = Math.ceil(parseFloat(getComputedStyle(slide).width));
          const useOffset =
            isEndless(carousel) &&
            !isRTL(carousel) &&
            (slide.offsetLeft > 0 || carousel.children[0]?.offsetLeft > 0);
          offset_x = useOffset
            ? slide.offsetLeft - scrollStartX(carousel)
            : isRTL(carousel)
              ? Math.abs(scrollStartX(carousel)) - width * index
              : width * index - scrollStartX(carousel);
        }
        const heightChanged = old_height !== new_height;
        const targetHeight = heightChanged ? new_height : false;
        carousel._autoHeightLockUntil = now + AUTO_HEIGHT_STABLE_MS;
        window.requestAnimationFrame(() => {
          scrollAnimate(carousel, offset_x, offset_y, targetHeight, old_height);
        });
      } else {
        window.requestAnimationFrame(() => {
          updateCarousel(carousel);
        });
      }
    };
    setTimeout(timeout_function, SCROLL_END_ACTION_DELAY_MS);
  };
  const hashNavigation = (e) => {
    // Hash navigation support
    if (!!location.hash) {
      let el = document.querySelector(location.hash);
      let carousel = el?.parentNode;
      if (
        !!carousel &&
        carousel.classList.contains("n-carousel__content") &&
        !carousel.parentNode.closest(".n-carousel__content")
      ) {
        let modal_carousel = document.querySelector(
          ".n-carousel--overlay > .n-carousel__content"
        );
        if (modal_carousel && modal_carousel !== carousel) {
          closeModal(modal_carousel);
        }
        if (carousel.parentNode.classList.contains("n-carousel--inline")) {
          closeModal(carousel);
        }
        if (isSafari) {
          // Safari has already scrolled and needs to rewind it scroll position in order to animate it
          scrollTo(
            carousel,
            carousel.offsetWidth * carousel.dataset.x,
            carousel.offsetHeight * carousel.dataset.y
          );
        }
        slideTo(carousel, Array.prototype.indexOf.call(carousel.children, el));
        window.nCarouselNav = [carousel, location.hash];
      }
    } else {
      if (window.nCarouselNav) {
        // Previously navigated to a slide
        let carousel = window.nCarouselNav[0];
        delete window.nCarouselNav;
        if (isSafari) {
          // Safari has already scrolled and needs to rewind it scroll position in order to animate it
          scrollTo(
            carousel,
            carousel.offsetWidth * carousel.dataset.x,
            carousel.offsetHeight * carousel.dataset.y
          );
        }
        slideTo(
          carousel,
          Array.prototype.indexOf.call(
            carousel.children,
            carousel.querySelector(":scope > :not([id])")
          )
        );
      }
    }
  };
  const nextSlideHeight = (el) => {
    if (!el) return 0;
    el.style.height = 0;
    el.style.overflow = "auto";
    const height = el.scrollHeight; // Ceiling when subpixel
    el.style.height = el.style.overflow = "";
    return height;
  };
  const getAutoHeightTarget = (content, slide) => {
    if (!content || !slide) return null;
    if (isVertical(content)) {
      slide.style.height = "auto";
      const computed_max_height = getComputedStyle(content).maxHeight;
      const max_height = computed_max_height.match(/px/)
        ? Math.ceil(parseFloat(computed_max_height))
        : MAX_HEIGHT_FALLBACK;
      const measured = Math.ceil(parseFloat(getComputedStyle(slide).height));
      slide.style.height = "";
      return Math.min(measured, max_height);
    }
    return Math.round(nextSlideHeight(slide));
  };
  const getIndex = (el) => 1 * (isVertical(el) ? el.dataset.y : el.dataset.x);
  const getIndexReal = (el) => {
    let active_slide = el.querySelector(":scope > [aria-current]");
    if (active_slide) {
      return [...el.children].indexOf(active_slide);
    } else {
      let hash_slide = null;
      if (location.hash && location.hash.length > 1) {
        try {
          hash_slide = el.querySelector(`:scope > ${location.hash}`);
        } catch (e) {
          // Invalid selector, ignore
        }
      }
      let hash_slide_index = hash_slide
        ? Array.prototype.indexOf.call(el.children, hash_slide)
        : -1;
      return hash_slide_index > -1 ? hash_slide_index : 0;
    }
  };
  const scrolledAncestor = (el) => {
    el = el.parentNode;
    while (el) {
      if (el.scrollTop !== 0 || el.scrollLeft !== 0) {
        return el;
      } else {
        el = el.parentNode;
      }
    }
    return false;
  };
  const scrolledAncestors = (el) => {
    let arr = [];
    let a = scrolledAncestor(el);
    while (
      a &&
      typeof a.scrollLeft !== "undefined" &&
      (a.scrollTop !== 0 || a.scrollLeft !== 0)
    ) {
      arr.push(a);
      a = scrolledAncestor(a);
    }
    return arr;
  };
  const isRTL = (el) => getComputedStyle(el).direction === "rtl";
  const toggleFullScreen = (el) => {
    el = getCarousel(el);
    let carousel = el.querySelector(":scope > .n-carousel__content");
    const restoreScroll = () => {
      if (!isFullScreen()) {
        el.nuiAncestors.forEach((el) => {
          window.requestAnimationFrame(() => {
            el.scrollLeft = el.nuiScrollX;
            el.scrollTop = el.nuiScrollY;
            delete el.nuiScrollX;
            delete el.nuiScrollY;
          });
        });
        delete el.nuiAncestors;
        el.removeEventListener("webkitfullscreenchange", restoreScroll);
      }
    };
    if (isFullScreen()) {
      // Exit full screen
      exitFullscreen();
      if (isSafari) {
        setTimeout(() => {
          el.style.display = "none";
          window.requestAnimationFrame(() => {
            el.style.display = "";
          });
        }, 0);
      }
    } else {
      snapToProp(carousel, "_fsSnapLogical");
      if (el.classList.contains("n-carousel--overlay")) {
        // Ensure overlays and any ancestor carousels remain interactive.
        clearSlidingLocks(el);
      }
      if (isSafari) {
        el.nuiAncestors = scrolledAncestors(el);
        el.nuiAncestors.forEach((el) => {
          el.nuiScrollX = el.scrollLeft;
          el.nuiScrollY = el.scrollTop;
        });
        el.addEventListener("webkitfullscreenchange", restoreScroll, false);
      }
      !!el.requestFullscreen
        ? el.requestFullscreen()
        : el.webkitRequestFullscreen();
    }
  };
  const scrollStartX = (el) => el.scrollLeft; // Get correct start scroll position for LTR and RTL
  const scrollTo = (el, x, y) => {
    el.scrollTo(isRTL(el) ? -1 * Math.abs(x) : x, y); // Scroll to correct scroll position for LTR and RTL
  };
  const verticalScrollTarget = (content, slide) => {
    if (!content || !slide) return 0;
    const align = getComputedStyle(slide).scrollSnapAlign;
    if (align === "center") {
      return Math.max(
        0,
        slide.offsetTop + slide.offsetHeight / 2 - content.clientHeight / 2
      );
    }
    return slide.offsetTop;
  };
  const getVerticalIndexFromScroll = (content) => {
    let index = 0;
    let nearest = Infinity;
    [...content.children].forEach((child, i) => {
      const dist = Math.abs(content.scrollTop - child.offsetTop);
      if (dist < nearest) {
        nearest = dist;
        index = i;
      }
    });
    return index;
  };
  const getScrollEndSlideIndex = (carousel, carouselStyle) => {
    if (isEndless(carousel)) {
      const visIdx = getNearestVisualIndex(carousel, isVertical(carousel));
      if (visIdx >= 0) return visIdx;
    }
    let index;
    if (isVertical(carousel)) {
      if (isAutoHeight(carousel)) {
        index = Math.abs(
          Math.round(
            carousel.scrollTop /
              (carousel.offsetHeight -
                parseFloat(carouselStyle.paddingBlockStart) -
                parseFloat(carouselStyle.paddingBlockEnd))
          )
        );
      } else {
        index = getVerticalIndexFromScroll(carousel);
      }
    } else {
      index = Math.abs(
        Math.round(
          carousel.scrollLeft /
            (carousel.offsetWidth -
              parseFloat(carouselStyle.paddingInlineStart) -
              parseFloat(carouselStyle.paddingInlineEnd))
        )
      );
    }
    if (index >= carousel.children.length) {
      index = carousel.children.length - 1;
    }
    return index;
  };
  // Shared mode-transition helpers (fullscreen + overlay):
  // Save a stable "logical" slide index (works for endless because slides get re-ordered).
  const snapLogicalIndex = (content) => {
    if (!content) return null;
    const logical = getIndexReal(content);
    return Number.isFinite(logical) ? logical : null;
  };
  const snapToProp = (content, prop) => {
    if (!content) return null;
    const snap = snapLogicalIndex(content);
    if (Number.isFinite(snap)) content[prop] = snap;
    return snap;
  };
  const restoreLogicalAfterLayout = (content, logicalIndex, clearProp) => {
    if (!content || !Number.isFinite(logicalIndex)) return;
    window.requestAnimationFrame(() =>
      window.requestAnimationFrame(() => {
        const target = content.children[logicalIndex];
        if (!target) return;
        content.scrollLeft = target.offsetLeft || 0;
        content.scrollTop = verticalScrollTarget(content, target);
        updateCarousel(content, true);
        const w = getCarousel(content);
        if (w && (w.classList.contains("n-carousel--overlay") || w === document.fullscreenElement)) {
          clearSlidingLocks(w);
        }
        if (clearProp) delete content[clearProp];
      })
    );
  };
  const restoreFromPropAfterLayout = (content, prop, clearOnRestore = false) => {
    if (!content) return;
    const logicalIndex = Number.isFinite(content[prop]) ? content[prop] : snapLogicalIndex(content);
    if (!Number.isFinite(logicalIndex)) return;
    restoreLogicalAfterLayout(content, logicalIndex, clearOnRestore ? prop : null);
  };
  const getScroll = (el) =>
    el === window
      ? {
          x: el.scrollX,
          y: el.scrollY,
        }
      : {
          x: scrollStartX(el),
          y: el.scrollTop,
        };
  let firstFocusableElement = null;
  let focusableContent = null;
  let lastFocusableElement = null;
  const focusHandler = (e) => {
    let isTabPressed = e.key === "Tab";
    if (!isTabPressed) {
      return;
    }
    if (e.shiftKey) {
      // if shift key pressed for shift + tab combination
      if (document.activeElement === firstFocusableElement) {
        lastFocusableElement.focus(); // add focus for the last focusable element
        e.preventDefault();
      }
    } else {
      // if tab key is pressed
      if (document.activeElement === lastFocusableElement) {
        // if focused has reached to last focusable element then focus first focusable element after pressing tab
        firstFocusableElement.focus(); // add focus for the first focusable element
        e.preventDefault();
      }
    }
  };
  const trapFocus = (modal, off = false) => {
    // FROM: https://uxdesign.cc/how-to-trap-focus-inside-modal-to-make-it-ada-compliant-6a50f9a70700
    // add all the elements inside modal which you want to make focusable
    firstFocusableElement = modal.querySelectorAll(focusableElements)[0]; // get first element to be focused inside modal
    focusableContent = modal.querySelectorAll(focusableElements);
    lastFocusableElement = focusableContent[focusableContent.length - 1]; // get last element to be focused inside modal
    if (off) {
      modal.removeEventListener("keydown", focusHandler);
    } else {
      modal.addEventListener("keydown", focusHandler);
      firstFocusableElement.focus();
    }
  };
  const paddingX = (el) =>
    parseInt(getComputedStyle(el).paddingInlineStart) * 2;
  const paddingY = (el) => parseInt(getComputedStyle(el).paddingBlockStart) * 2;
  const getControl = (carousel, control) => {
    let detached_control = document.querySelector(
      `${control}[data-for="${carousel.id}"]`
    );
    if (detached_control) {
      return detached_control;
    }
    for (let el of carousel.children) {
      if (el.matches(control)) {
        return el;
      }
      if (!el.matches(".n-carousel__content") && el.querySelector(control)) {
        return el.querySelector(control);
      }
    }
  };
  const closestCarousel = (el) => {
    if (!el) return null;
    const wrapper = el.closest('[class*="n-carousel"]');
    if (!wrapper) return null;
    const related_by_id = wrapper.dataset.for;
    if (related_by_id) {
      return document.getElementById(related_by_id)?.querySelector(".n-carousel__content") ?? null;
    }
    return el.closest(".n-carousel")?.querySelector(".n-carousel__content") ?? null;
  };
  const scrollAnimate = (
    el,
    distanceX,
    distanceY,
    new_height,
    old_height = false
  ) =>
    new Promise((resolve) => {
      const wrapper = getCarousel(el);
      const shouldAdjustHeight =
        new_height !== false && new_height !== null && new_height !== undefined;
      const customDuration =
        wrapper.dataset.duration !== undefined
          ? parseFloat(wrapper.dataset.duration) * 1000
          : NaN;
      const targetX = getScroll(el).x + distanceX;
      const targetY = getScroll(el).y + distanceY;
      if (
        !!wrapper.nextSlideInstant ||
        !wrapper.dataset.ready ||
        prefersReducedMotion() ||
        wrapper.matches(".n-carousel--instant") ||
        (Number.isFinite(customDuration) && customDuration <= 0)
      ) {
        scrollTo(el, targetX, targetY);
        if (shouldAdjustHeight) el.style.height = `${new_height}px`;
        delete wrapper.nextSlideInstant;
        updateCarousel(el);
        resolve(el);
        return;
      }
      observersOff(el);
      const startX = el.scrollLeft;
      const startY = el.scrollTop;
      const hasScroll = Math.abs(distanceX) >= 1 || Math.abs(distanceY) >= 1;
      if (Number.isFinite(customDuration) && customDuration > 0) {
        const startH = shouldAdjustHeight
          ? old_height || el.offsetHeight
          : 0;
        const deltaH = shouldAdjustHeight ? new_height - startH : 0;
        if (shouldAdjustHeight) {
          el.style.transition = "none";
          if (isVertical(el) && isAutoHeight(el)) {
            el.style.setProperty("--subpixel-compensation", 0);
          }
        }
        const t0 = performance.now();
        const step = (now) => {
          const t = Math.min(1, (now - t0) / customDuration);
          const ease = -(Math.cos(Math.PI * t) - 1) / 2;
          if (hasScroll) {
            scrollTo(el, startX + distanceX * ease, startY + distanceY * ease);
          }
          if (shouldAdjustHeight) {
            el.style.height = `${startH + deltaH * ease}px`;
          }
          if (t < 1) {
            window.requestAnimationFrame(step);
          } else {
            if (shouldAdjustHeight) {
              el.style.transition = "";
              el.style.height = `${new_height}px`;
            }
            el._ncIgnoreStaleScrollEnd = false;
            scrollTo(el, targetX, targetY);
            updateCarousel(el);
            resolve(el);
          }
        };
        window.requestAnimationFrame(step);
        return;
      }
      if (shouldAdjustHeight) {
        if (!el.style.height && old_height) {
          el.style.height = `${old_height}px`;
          el.offsetHeight; // Force reflow so CSS height transition animates from current px height
        }
        el.style.height = `${new_height}px`;
        if (isVertical(el) && isAutoHeight(el)) {
          el.style.setProperty("--subpixel-compensation", 0);
        }
      } else if (!isVertical(el)) {
        el.style.height = "";
      }
      if (hasScroll) {
        el.scrollTo({ left: targetX, top: targetY, behavior: "smooth" });
      }
      let done = false;
      const onDone = () => {
        if (done) return;
        done = true;
        el._ncIgnoreStaleScrollEnd = false;
        clearTimeout(fallback);
        unbind();
        scrollTo(el, targetX, targetY);
        if (shouldAdjustHeight) el.style.height = `${new_height}px`;
        updateCarousel(el);
        resolve(el);
      };
      const onScrollEnd = () => {
        if (
          el._ncIgnoreStaleScrollEnd &&
          hasScroll &&
          Math.abs(el.scrollLeft - startX) < 2 &&
          Math.abs(el.scrollTop - startY) < 2
        ) {
          el._ncIgnoreStaleScrollEnd = false;
          return;
        }
        onDone();
      };
      const unbind = hasScroll ? bindScrollEnd(el, onScrollEnd) : () => {};
      const fallback = setTimeout(
        onDone,
        hasScroll ? slidingDurationMs(wrapper) : shouldAdjustHeight ? 320 : 0
      );
    });
  const updateCarousel = (el, forced = false) => {
    // Forced means never skip unnecessary update
    // Called on init and scroll end
    // Skip update entirely if there's ANY overlay carousel descendant
    // Overlay carousels need to remain interactive and shouldn't be managed by parent
    // But if forced, allow update (e.g., when overlay is being closed and we need to refresh parent)
    const overlayDescendant = hasOverlayDescendant(el);
    if (overlayDescendant && !forced) {
      // Don't update parent carousel when an overlay descendant exists anywhere
      // This prevents parent from setting inert on overlay carousels
      // But allow forced updates (e.g., when closing overlay)
      return;
    }
    // Skip update if explicitly marked to skip (e.g., during brief fullscreen toggle moment)
    // But only skip scroll position calculations, not inert attribute updates
    const shouldSkipScrollCalc = el.dataset.skipUpdate === "true" && !forced;
    observersOff(el);
    const wrapper = el.parentElement;
    const fsEl = fullscreenWrapper();
    const isWrapperFullscreen = !!(wrapper && fsEl && wrapper === fsEl);
    const isWrapperOverlay = !!(
      wrapper &&
      wrapper.classList &&
      wrapper.classList.contains("n-carousel--overlay")
    );
    const firstChild = el.firstElementChild;
    if (!firstChild) {
      // Nothing to compute (empty carousel content). Keep observers consistent and bail.
      observersOn(el);
      return;
    }
    const cw = ceilingWidth(firstChild);
    const ch = ceilingHeight(firstChild);
    // If we should skip scroll calculations (during fullscreen toggle), use saved values
    let saved_x = el.dataset.x; // On displaced slides and no change
    let saved_y = el.dataset.y;
    if (shouldSkipScrollCalc) {
      // Keep existing values, don't recalculate scroll positions
      // This prevents parent disruption during overlay fullscreen toggle
    } else {
      const visIdx = isEndless(el) ? getNearestVisualIndex(el, isVertical(el)) : -1;
      el.dataset.x =
        visIdx >= 0 && !isVertical(el)
          ? visIdx
          : Math.abs(Math.round(scrollStartX(el) / cw));
      el.dataset.y =
        visIdx >= 0 && isVertical(el)
          ? visIdx
          : Math.abs(
              isFixedHeightVertical(el)
                ? getVerticalIndexFromScroll(el)
                : Math.round(el.scrollTop / ch)
            );
    }
    // When inline
    if (el.dataset.x === "NaN") {
      el.dataset.x = 0;
    }
    if (el.dataset.y === "NaN") {
      el.dataset.y = 0;
    }
    let active_index;
    let active_slide;
    let old_active_slide = el.querySelector(":scope > [aria-current]");
    if (shouldSkipScrollCalc) {
      // During fullscreen toggle, use the current active slide without recalculating
      // This prevents parent disruption but still allows inert updates
      active_slide = old_active_slide || el.children[0];
      active_index = active_slide ? Array.prototype.indexOf.call(el.children, active_slide) : 0;
      if (active_index < 0) active_index = 0;
      if (active_index >= el.children.length) active_index = el.children.length - 1;
    } else {
      active_index = getIndex(el);
      if (active_index >= el.children.length) {
        active_index = el.children.length - 1;
      }
      if (!isAutoHeight(wrapper)) {
        // Dynamic change from auto height to normal
        el.style.height = "";
      }
      active_slide = el.children[active_index];
    }
    if (old_active_slide && !forced) {
      if (active_slide === old_active_slide) {
        // Scroll snapping back to the same slide must also undo any optimistic
        // index-button state set before the scroll started.
        const index = getControl(getCarousel(el), ".n-carousel__index");
        if (index) {
          setIndexControlActive(index, active_index);
        }
        el.dataset.x = saved_x;
        el.dataset.y = saved_y;
        observersOn(el);
        return;
      }
      old_active_slide.removeAttribute("aria-current");
      old_active_slide.style.height = "";
      if (!isVertical(el)) {
        el.style.height = "";
      }
    }
    // active_slide.ariaCurrent = true; // Unsupported by FF
    active_slide.setAttribute("aria-current", true);
    // Forced updates are used during mode transitions (overlay/fullscreen) and can temporarily leave
    // multiple slides marked as aria-current. Normalize to exactly one so getIndexReal() and index UI
    // don't latch onto the first stale match.
    if (forced) {
      el.querySelectorAll(":scope > [aria-current]").forEach((n) => {
        if (n !== active_slide) n.removeAttribute("aria-current");
      });
    }
    if (isWrapperFullscreen) el._fsSnapLogical = active_index;
    if (isWrapperOverlay) el._ovSnapLogical = active_index;
    var active_index_real = (el.dataset.x = el.dataset.y = getIndexReal(el));
    // Only set data-sliding if we're actually changing slides or forced update
    // This prevents flashing when updateCarousel is called multiple times for the same slide
    // Never set data-sliding on overlay carousels that are in fullscreen (they need to be clickable)
    const isOverlayInFullscreen = isWrapperOverlay && isWrapperFullscreen;
    const isSlideChange = active_slide !== old_active_slide;
    if (isAutoHeight(wrapper) && isSlideChange) {
      clearAutoHeightLock(el);
      lockAutoHeight(el, active_slide);
    }
    if (isSlideChange && !isOverlayInFullscreen) {
      setSliding(wrapper);
    } else if (isOverlayInFullscreen || hasFullscreenDescendant(wrapper)) {
      // Ensure data-sliding is cleared for overlay in fullscreen
      clearSliding(wrapper);
    }
    let compensated = false;
    if (!shouldSkipScrollCalc) {
      compensated = syncEndlessOrder(el, active_slide, active_index_real);
    }
    active_slide.style.height = "";
    wrapper.style.setProperty(
      "--height",
      `${
        isAutoHeight(el)
          ? nextSlideHeight(active_slide)
          : active_slide.scrollHeight
      }px`
    );
    window.requestAnimationFrame(() => {
      if (!el.parentNode.dataset.ready && isAutoHeight(el) && isVertical(el)) {
        el.style.height = `${
          parseFloat(getComputedStyle(el).height) - paddingY(el)
        }px`;
      }
    });
    // Sliding to a slide with a hash? Update the URI
    if (getComputedStyle(el).visibility !== "hidden") {
      let previously_active = document.activeElement;
      let hash = active_slide.id;
      if (
        !!el.parentNode.dataset.ready &&
        !!hash &&
        !el.parentNode.closest(".n-carousel__content")
      ) {
        // Hash works only with top-level carousel
        location.hash = `#${hash}`;
      }
      if (
        !!el.parentNode.dataset.ready &&
        !hash &&
        !el.parentNode.closest(".n-carousel__content") &&
        window.nCarouselNav
      ) {
        // Hash works only with top-level carousel
        location.hash = "";
      }
      previously_active.focus();
    }
    // Fix buttons
    let index = getControl(getCarousel(el), ".n-carousel__index");
    if (!!index) {
      index.querySelector("[aria-current]")?.removeAttribute("aria-current");
      // index.children[active_index_real].ariaCurrent = true; // Unsupported by FF
      const controls = indexControls(index);
      const rawIdx = Number.isFinite(active_index_real) ? active_index_real : 0;
      const safeIdx =
        controls.length > 0
          ? Math.max(0, Math.min(controls.length - 1, rawIdx))
          : 0;
      controls[safeIdx]?.setAttribute("aria-current", true);
    }
    // Disable focus on children of non-active slides
    // Active slides of nested carousels should also have disabled focus
    [...el.children].forEach((el) => {
      // Native "inert" attribute to replace the below "focusDisabled" loops from June 2022.
      // NEVER set inert on:
      // 1. Fullscreen elements (they need to be interactive)
      // 2. Slides inside overlay carousels (they need to be interactive)
      // 3. Slides containing overlay carousel descendants
      // 4. Slides inside a fullscreen carousel wrapper
      // 5. Slides containing an overlay carousel that is currently in fullscreen
      const isFullscreen = el === document.fullscreenElement || el === document.webkitFullscreenElement;
      const wrapperIsFullscreen = isWrapperFullscreen;
      const wrapperIsOverlay = isWrapperOverlay;
      const hasOverlayDescendant = el.querySelector && el.querySelector(".n-carousel--overlay") !== null;
      // Check if this slide contains an overlay carousel that is currently in fullscreen
      // The fullscreen element is the wrapper (.n-carousel), not the content
      let overlayInFullscreen = false;
      if (hasOverlayDescendant) {
        const overlayWrapper = el.querySelector(".n-carousel--overlay");
        if (overlayWrapper && (overlayWrapper === document.fullscreenElement || overlayWrapper === document.webkitFullscreenElement)) {
          overlayInFullscreen = true;
        }
      }
      if (isFullscreen || wrapperIsFullscreen || wrapperIsOverlay || hasOverlayDescendant || overlayInFullscreen) {
        // These should never be inert - always remove it
        el.inert = false;
        el.removeAttribute('inert');
      } else {
        // Normal slide - set inert based on whether it's active
        el.inert = el === active_slide ? false : true;
      }
      if (isSafari && fsEl && el.querySelector(".n-carousel:-webkit-full-screen")) {
        // Safari full screen bug: parent scroll resets to 0, first slide becomes active and the full screen child lightbox is inside an inert parent
        let current = el.parentNode.querySelector(
          ':scope > [aria-current="true"]'
        );
        current.inert = true;
        current.removeAttribute("aria-current");
        el.inert = false;
        el.setAttribute("aria-current", true);
      }
    });
    if (/--vertical.*--auto-height/.test(wrapper.classList)) {
      el.scrollTop =
        isEndless(el) && (active_slide.offsetTop > 0 || el.children[0]?.offsetTop > 0)
          ? active_slide.offsetTop
          : el.offsetHeight * active_index_real;
    }
    window.requestAnimationFrame(() => {
      if (compensated) {
        window.requestAnimationFrame(() => {
          if (!isSliding(wrapper)) el._ncIgnoreStaleScrollEnd = false;
          observersOn(el);
        });
      } else {
        observersOn(el);
      }
    });
  };
  const finishVerticalProgrammaticScroll = (el, snap) => {
    el._ncIgnoreStaleScrollEnd = false;
    el.style.scrollSnapType = snap || "";
    delete el.dataset.next;
    updateCarousel(el);
    clearSliding(el.parentNode);
  };
  const scrollVerticalProgrammaticTo = (el, y, smooth) => {
    const snap = el.style.scrollSnapType;
    el.style.scrollSnapType = "none";
    const startY = el.scrollTop;
    if (!smooth || Math.abs(y - startY) < 1) {
      scrollTo(el, el.scrollLeft, y);
      finishVerticalProgrammaticScroll(el, snap);
      return;
    }
    const unbind = bindScrollEnd(el, () => {
      if (el._ncIgnoreStaleScrollEnd && Math.abs(el.scrollTop - startY) < 2) {
        el._ncIgnoreStaleScrollEnd = false;
        return;
      }
      unbind();
      finishVerticalProgrammaticScroll(el, snap);
    });
    el.scrollTo({
      top: y,
      left: el.scrollLeft,
      behavior: "smooth",
    });
  };
  const clearHorizontalProgrammaticScroll = (el) => {
    if (el._ncProgrammaticScrollUnbind) {
      el._ncProgrammaticScrollUnbind();
      el._ncProgrammaticScrollUnbind = null;
    }
    if (el._ncProgrammaticScrollTimer) {
      clearTimeout(el._ncProgrammaticScrollTimer);
      el._ncProgrammaticScrollTimer = null;
    }
    if (el._ncProgrammaticScrollFrame) {
      cancelAnimationFrame(el._ncProgrammaticScrollFrame);
      el._ncProgrammaticScrollFrame = null;
    }
  };
  const finishHorizontalProgrammaticScroll = (el) => {
    el._ncIgnoreStaleScrollEnd = false;
    clearHorizontalProgrammaticScroll(el);
    if (!el.parentNode) return;
    updateCarousel(el);
    clearSliding(el.parentNode);
  };
  const scrollHorizontalProgrammaticTo = (el, x, y, smooth) => {
    clearHorizontalProgrammaticScroll(el);
    if (!smooth || (el.scrollLeft === x && el.scrollTop === y)) {
      el.scrollTo({ top: y, left: x, behavior: "auto" });
      el._ncProgrammaticScrollFrame = window.requestAnimationFrame(() => {
        el._ncProgrammaticScrollFrame = null;
        finishHorizontalProgrammaticScroll(el);
      });
      return;
    }
    const startX = el.scrollLeft;
    const startY = el.scrollTop;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      finishHorizontalProgrammaticScroll(el);
    };
    const onScrollEnd = () => {
      if (
        el._ncIgnoreStaleScrollEnd &&
        (Math.abs(x - startX) >= 2 || Math.abs(y - startY) >= 2) &&
        Math.abs(el.scrollLeft - startX) < 2 &&
        Math.abs(el.scrollTop - startY) < 2
      ) {
        el._ncIgnoreStaleScrollEnd = false;
        return;
      }
      finish();
    };
    el._ncProgrammaticScrollUnbind = bindScrollEnd(el, onScrollEnd);
    el._ncProgrammaticScrollTimer = setTimeout(
      finish,
      slidingDurationMs(el.parentNode)
    );
    el.scrollTo({ top: y, left: x, behavior: "smooth" });
  };
  const slide = (el, offsetX = 0, offsetY = 0, index) => {
    clearTimeout(el.nCarouselTimeout);
    if (!isSliding(el.parentNode)) {
      setSliding(el.parentNode);
      const curIndex = getIndexReal(el);
      let old_height = el.children[curIndex].offsetHeight;
      let new_height = old_height;

      // Auto-height uses viewport-relative scroll math (index × height, scrollAnimate).
      // Do not route through verticalScrollTarget / dataset.next — that is fixed-height only.
      if (isAutoHeight(el)) {
        let old_scroll_left = scrollStartX(el);
        let old_scroll_top = el.scrollTop;
        let targetSlide = el.children[index];
        if (isVertical(el)) {
          const measured = getAutoHeightTarget(el, targetSlide);
          new_height = Number.isFinite(measured) ? measured : old_height;
        } else {
          new_height = nextSlideHeight(targetSlide);
          let prior_height =
            curIndex === index
              ? new_height
              : nextSlideHeight(el.children[curIndex]);
          el.parentNode.style.setProperty("--height", `${prior_height}px`);
        }
        scrollTo(el, old_scroll_left + paddingX(el) / 2, old_scroll_top); // iPad bug
        scrollTo(el, old_scroll_left, old_scroll_top);
        if (isVertical(el)) {
          const visIndex =
            isEndless(el) && old_height > 0
              ? Math.round(targetSlide.offsetTop / old_height)
              : index;
          offsetY = offsetY - visIndex * old_height + visIndex * new_height;
        }
        window.requestAnimationFrame(() => {
          scrollAnimate(
            el,
            offsetX,
            offsetY,
            new_height === old_height ? false : new_height,
            old_height
          );
        });
        return;
      }

      observersOff(el);
      window.requestAnimationFrame(() => {
        if (!el.parentNode.dataset.duration) {
          const target = el.children[index];
          const smooth = !prefersReducedMotion();
          if (isFixedHeightVertical(el)) {
            el.dataset.next = index;
            scrollVerticalProgrammaticTo(
              el,
              verticalScrollTarget(el, target),
              smooth
            );
          } else {
            scrollHorizontalProgrammaticTo(
              el,
              el.scrollLeft + offsetX,
              el.scrollTop + offsetY,
              smooth
            );
          }
        } else {
          scrollAnimate(
            el,
            offsetX,
            offsetY,
            new_height === old_height ? false : new_height,
            old_height
          );
        }
      });
    }
  };
  const slideNext = (el) => {
    let index = getIndexReal(el);
    slideTo(el, index >= el.children.length - 1 ? 0 : index + 1);
  };
  const slidePrevious = (el) => {
    let index = getIndexReal(el);
    slideTo(el, index === 0 ? el.children.length - 1 : index - 1);
  };
  const slideTo = (el, index) => {
    if (isVertical(el)) {
      const target = el.children[index];
      if (!target) return;
      const useOffset =
        isFixedHeightVertical(el) ||
        (isEndless(el) && (target.offsetTop > 0 || el.children[0]?.offsetTop > 0));
      slide(
        el,
        0,
        useOffset
          ? verticalScrollTarget(el, target) - el.scrollTop
          : ceilingHeight(target) * index - el.scrollTop,
        index
      );
    } else {
      const target = el.children[index];
      if (!target) return;
      const width = Math.ceil(parseFloat(getComputedStyle(target).width));
      const useOffset =
        isEndless(el) && !isRTL(el) && (target.offsetLeft > 0 || el.children[0]?.offsetLeft > 0);
      const new_offset = useOffset
        ? target.offsetLeft - scrollStartX(el)
        : isRTL(el)
          ? Math.abs(scrollStartX(el)) - width * index
          : width * index - scrollStartX(el);
      slide(el, new_offset, 0, index);
    }
  };
  const carouselKeys = (e) => {
    let keys = [
      "ArrowLeft",
      "ArrowRight",
      "ArrowUp",
      "ArrowDown",
      "PageUp",
      "PageDown",
      "Home",
      "End",
    ];
    let el = getCarousel(e.target)
      .querySelector(":scope > .n-carousel__content");
    if (keys.includes(e.key)) {
      // Capture relevant keys
      // e.preventDefault();
      switch (e.key) {
        case "ArrowLeft": {
          isRTL(el) ? slideNext(el) : slidePrevious(el);
          break;
        }
        case "ArrowRight": {
          isRTL(el) ? slidePrevious(el) : slideNext(el);
          break;
        }
        case "ArrowUp":
        case "PageUp": {
          slidePrevious(el);
          break;
        }
        case "ArrowDown":
        case "PageDown": {
          slideNext(el);
          break;
        }
        case "Home": {
          slideTo(el, 0);
          break;
        }
        case "End": {
          slideTo(el, el.children.length - 1);
          break;
        }
      }
    }
  };
  const slidePreviousEvent = (e) =>
    slidePrevious(closestCarousel(e.target.closest('[class*="n-carousel"]')));
  const slideNextEvent = (e) =>
    slideNext(closestCarousel(e.target.closest('[class*="n-carousel"]')));
  const slideIndexEvent = (e) => {
    let el = e.target.closest("a, button");
    if (el && !(el.href && (e.ctrlKey || e.metaKey))) {
      // Thumbnails may be wrapped (e.g. per-item divs); indexControls(el.parentNode) would
      // then only see one control and logical_index would always be 0.
      const indexParent = el.closest(".n-carousel__index");
      if (!indexParent) return;
      // Gallery thumbs are often <a href="…">; block navigation once we know this is index UI.
      e.preventDefault();
      const wrapper =
        (indexParent.dataset.for &&
          document.querySelector(`.n-carousel#${indexParent.dataset.for}`)) ||
        el.closest(".n-carousel");
      if (!wrapper) return;
      const carousel = wrapper.querySelector(":scope > .n-carousel__content");
      if (!carousel) return;
      const logical_index = Array.prototype.indexOf.call(
        indexControls(indexParent),
        el
      );
      if (logical_index < 0) return;
      if (
        wrapper.classList.contains("n-carousel--inline") &&
        !isModal(carousel)
      ) {
        wrapper.nextSlideInstant = true;
        openModal(carousel, true, logical_index);
      } else {
        if (isSliding(wrapper)) return false;
        setIndexControlActive(indexParent, logical_index);
        slideTo(carousel, logical_index);
      }
      return false;
    }
  };
  const enableLightboxClickToOpen = (wrapper, content, hasOverlayToggle) => {
    if (!wrapper || !content) return;
    if (!wrapper.classList.contains("n-carousel--lightbox")) return;
    // Only enable "click image to open overlay" when there is an explicit overlay toggle button.
    // Otherwise opening a modal via image click can be confusing/less accessible to close.
    if (!hasOverlayToggle) return;

    let down = null;
    const isInteractive = (el) =>
      !!(el && el.closest && el.closest("a, button, input, select, textarea, label"));
    const toDirectChild = (el, parent) => {
      let cur = el;
      while (cur && cur !== parent && cur.parentNode !== parent) cur = cur.parentNode;
      return cur && cur.parentNode === parent ? cur : null;
    };
    content.addEventListener(
      "pointerdown",
      (e) => {
        const t = e.target;
        if (!t) return;
        const img =
          (t.matches && t.matches("img") && t) ||
          (t.closest && t.closest("picture") && t.closest("picture").querySelector("img")) ||
          null;
        if (!img) return;
        if (isInteractive(img)) return;
        down = { x: e.clientX, y: e.clientY };
      },
      { passive: true }
    );

    content.addEventListener("click", (e) => {
      if (wrapper.classList.contains("n-carousel--overlay")) return;
      const t = e.target;
      if (!t) return;

      // Only on images (or picture -> img).
      const img =
        (t.matches && t.matches("img") && t) ||
        (t.closest && t.closest("picture") && t.closest("picture").querySelector("img")) ||
        null;
      if (!img) return;

      // Don't hijack clicks on interactive content.
      if (isInteractive(img)) return;

      // Ignore drag/swipe.
      if (down) {
        const dx = Math.abs((down.x || 0) - e.clientX);
        const dy = Math.abs((down.y || 0) - e.clientY);
        down = null;
        if (dx > 6 || dy > 6) return;
      }

      const slideEl = toDirectChild(img, content);
      const idxLogical = slideEl
        ? Array.prototype.indexOf.call(content.children, slideEl)
        : getIndexReal(content);
      // Open overlay to the clicked/active slide.
      openModal(content, true, idxLogical);
    });
  };
  const enableLightboxCrossAxisClose = (wrapper, content) => {
    if (!wrapper || !content) return;
    if (!wrapper.classList.contains("n-carousel--lightbox")) return;
    if (!wrapper.classList.contains("n-carousel--overlay")) return;
    if (wrapper._ncCrossAxisCloseCleanup) return;

    const CROSS_AXIS_THRESHOLD = 120; // px
    const INTENT_RATIO = 2; // cross-axis must dominate main-axis by this ratio

    const isScrollableY = (el) => {
      if (!el || el === document.documentElement || el === document.body) return false;
      const cs = getComputedStyle(el);
      const oy = cs.overflowY;
      return (
        (oy === "auto" || oy === "scroll") &&
        el.scrollHeight > el.clientHeight + 1
      );
    };
    const isScrollableX = (el) => {
      if (!el || el === document.documentElement || el === document.body) return false;
      const cs = getComputedStyle(el);
      const ox = cs.overflowX;
      return (
        (ox === "auto" || ox === "scroll") &&
        el.scrollWidth > el.clientWidth + 1
      );
    };
    const closestScrollable = (start, axis) => {
      let cur = start && start.nodeType === 1 ? start : null;
      while (cur && cur !== wrapper) {
        if (axis === "y" ? isScrollableY(cur) : isScrollableX(cur)) return cur;
        cur = cur.parentElement;
      }
      return null;
    };
    const atEdge = (el, axis, delta) => {
      if (!el) return true;
      if (axis === "y") {
        const top = el.scrollTop;
        const max = el.scrollHeight - el.clientHeight;
        return delta < 0 ? top <= 0 : top >= max - 1;
      }
      const left = el.scrollLeft;
      const max = el.scrollWidth - el.clientWidth;
      return delta < 0 ? left <= 0 : left >= max - 1;
    };

    let wheelAcc = 0;
    let wheelTimer = null;
    const resetWheel = () => {
      wheelAcc = 0;
      if (wheelTimer) clearTimeout(wheelTimer);
      wheelTimer = null;
    };
    const allowCrossAxisClose = (target, axis, cross, main) => {
      if (!Number.isFinite(cross) || !Number.isFinite(main)) return false;
      // Require clear cross-axis intent.
      if (Math.abs(cross) < INTENT_RATIO * Math.abs(main)) return false;
      // If there's a scrollable element in the cross axis, only close on "overscroll" at its edge.
      const sc = closestScrollable(target, axis);
      if (sc && !atEdge(sc, axis, cross)) return false;
      return true;
    };

    const wheel = (e) => {
      if (!wrapper.classList.contains("n-carousel--overlay")) return resetWheel();
      // Don't close overlay via cross-axis gesture while the overlay is fullscreen.
      if (fullscreenWrapper && fullscreenWrapper() === wrapper) return resetWheel();
      // Only for overlays; ignore if fullscreen restore / sliding lock window is active.
      if (prefersReducedMotion()) return;
      const vertical = isVertical(content);
      const cross = vertical ? e.deltaX : e.deltaY;
      const main = vertical ? e.deltaY : e.deltaX;
      const axis = vertical ? "x" : "y";
      if (!allowCrossAxisClose(e.target, axis, cross, main)) return resetWheel();

      wheelAcc += cross;
      if (!wheelTimer) {
        wheelTimer = setTimeout(resetWheel, OVERLAY_GESTURE_DEBOUNCE_MS);
      }

      if (Math.abs(wheelAcc) >= CROSS_AXIS_THRESHOLD) {
        resetWheel();
        closeModal(content);
      }
    };

    // Touch swipe (mobile).
    let touchStart = null;
    const touchstart = (e) => {
      if (!wrapper.classList.contains("n-carousel--overlay")) return;
      // Don't close overlay via cross-axis gesture while the overlay is fullscreen.
      if (fullscreenWrapper && fullscreenWrapper() === wrapper) return;
      const t = e.touches && e.touches[0];
      if (!t) return;
      touchStart = { x: t.clientX, y: t.clientY, target: e.target };
    };
    const touchmove = (e) => {
      if (!touchStart) return;
      if (!wrapper.classList.contains("n-carousel--overlay")) {
        touchStart = null;
        return;
      }
      if (fullscreenWrapper && fullscreenWrapper() === wrapper) {
        touchStart = null;
        return;
      }
      const t = e.touches && e.touches[0];
      if (!t) return;
      const dx = t.clientX - touchStart.x;
      const dy = t.clientY - touchStart.y;
      const vertical = isVertical(content);
      const cross = vertical ? dx : dy;
      const main = vertical ? dy : dx;
      const axis = vertical ? "x" : "y";
      if (!allowCrossAxisClose(touchStart.target, axis, cross, main)) return;

      if (Math.abs(cross) >= CROSS_AXIS_THRESHOLD) {
        touchStart = null;
        closeModal(content);
      }
    };
    const touchend = () => {
      touchStart = null;
    };

    wrapper.addEventListener("wheel", wheel, { passive: true });
    wrapper.addEventListener("touchstart", touchstart, { passive: true });
    wrapper.addEventListener("touchmove", touchmove, { passive: true });
    wrapper.addEventListener("touchend", touchend, { passive: true });
    wrapper.addEventListener("touchcancel", touchend, { passive: true });

    wrapper._ncCrossAxisCloseCleanup = () => {
      resetWheel();
      wrapper.removeEventListener("wheel", wheel);
      wrapper.removeEventListener("touchstart", touchstart);
      wrapper.removeEventListener("touchmove", touchmove);
      wrapper.removeEventListener("touchend", touchend);
      wrapper.removeEventListener("touchcancel", touchend);
      delete wrapper._ncCrossAxisCloseCleanup;
    };
  };
  const closeModalOnBodyClick = (e) => {
    let overlay = document.querySelector(".n-carousel--overlay");
    if (overlay && e.key === "Escape") {
      // Avoid double-close when the overlay itself already handled Escape (bubbling).
      if (e.__nCarouselHandledEscape) {
        return;
      }
      // If fullscreen was just exited via Escape, don't also close the overlay.
      if (
        Number.isFinite(overlay._suppressOverlayEscapeUntil) &&
        performance.now() < overlay._suppressOverlayEscapeUntil
      ) {
        return;
      }
      closeModal(overlay);
    }
  };
  function prefersReducedMotion() {
    return (
      !!window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  }
  function activeSlideImage(carousel) {
    if (!carousel) return null;
    const active =
      carousel.querySelector(":scope > [aria-current]") || carousel.children[0];
    return active ? active.querySelector("img") : null;
  }
  function withOverlayViewTransition(wrapper, carousel, mutate, isClosing = false) {
    if (!wrapper || !carousel || typeof mutate !== "function") return mutate();
    if (prefersReducedMotion()) return mutate();
    // Firefox has buggy shared-element transitions for our overlays (open/close can drift).
    // Disable view transitions on Firefox for now.
    if (isFirefox) return mutate();
    if (typeof document.startViewTransition !== "function") return mutate();

    // Shared element for the transition:
    // - Lightbox: prefer image.
    // - Non-lightbox: prefer the entire active slide so complex layouts (image + text columns)
    //   move smoothly instead of only cross-fading.
    const active =
      carousel.querySelector(":scope > [aria-current]") || carousel.children[0];
    const shared =
      wrapper.classList.contains("n-carousel--lightbox") &&
      active &&
      active.querySelector
        ? active.querySelector("img") || active
        : active;
    if (!shared) return mutate();

    // Unique name per carousel instance to avoid conflicts across the document.
    const id =
      wrapper.id ||
      (wrapper._vtId ||
        (wrapper._vtId =
          (window.__nCarouselVTId = (window.__nCarouselVTId || 0) + 1)));
    shared.style.viewTransitionName = `n-carousel-overlay-${id}`;
    const vt = document.startViewTransition(() => mutate());
    // Cleanup.
    (vt.finished || Promise.resolve()).finally(() => {
      shared.style.viewTransitionName = "";
    });
  }
  const closeModal = (el) => {
    let carousel = closestCarousel(el);
    let wrapper = carousel ? getCarousel(carousel) : null;
    const closeNow = () => {
      // For inline carousels, if we're in fullscreen, just exit fullscreen and keep overlay
      if (wrapper && wrapper.classList.contains("n-carousel--inline") && wrapper.classList.contains("n-carousel--overlay") && isFullScreen()) {
        exitFullscreen();
        return; // Don't remove overlay class - keep it in overlay state
      }
      if (isFullScreen()) {
        exitFullscreen();
      }
      if (carousel) {
        // Snapshot the logical slide before the overlay state changes.
        snapToProp(carousel, "_ovSnapLogical");
        carousel.parentNode.toggleModal = true; // skip mutation observer
        wrapper.classList.remove("n-carousel--overlay");
        if (wrapper && wrapper._ncCrossAxisCloseCleanup) {
          wrapper._ncCrossAxisCloseCleanup();
        }
        trapFocus(wrapper, true); // Disable focus trap
        delete document.body.dataset.frozen;
        // If this overlay was a slide in a parent carousel, clear data-sliding on parent
        // This ensures the parent carousel is clickable after overlay closes
        let parentContent = wrapper.closest(".n-carousel__content");
        if (parentContent) {
          let parentCarousel = getCarousel(parentContent);
          if (parentCarousel) {
            clearSliding(parentCarousel);
            // Update the parent carousel to refresh active slide state
            // Use forced=true to ensure update happens even if overlay descendant check would skip it
            updateCarousel(parentContent, true);
          }
        }
        // Restore the current logical slide after layout settles (scrollbar/body lock changes can shift snap points).
        restoreFromPropAfterLayout(carousel, "_ovSnapLogical", true);
        if (isAutoHeight(carousel)) {
          // Overlay close can leave a stale auto-height; re-lock after layout settles.
          window.requestAnimationFrame(() =>
            window.requestAnimationFrame(() => {
              const active =
                carousel.querySelector(":scope > [aria-current]") || carousel.children[0];
              clearAutoHeightLock(carousel);
              lockAutoHeight(carousel, active);
              updateCarousel(carousel, true);
            })
          );
        }
      }
      // Only attached in non-dialog mode.
      document.body.removeEventListener("keyup", closeModalOnBodyClick);
    };
    withOverlayViewTransition(wrapper, carousel, closeNow, true);
  };
  const openModal = (el, skipRestore = false, openIndex = null) => {
    let carousel = closestCarousel(el);
    if (carousel) {
      let wrapper = getCarousel(carousel);
      // Snapshot the logical slide before the overlay state changes.
      const snap = snapLogicalIndex(carousel);
      const openNow = () => {
        carousel.parentNode.toggleModal = true; // skip mutation observer
        wrapper.classList.add("n-carousel--overlay");
        enableLightboxCrossAxisClose(wrapper, carousel);
        trapFocus(wrapper);
        setTimeout(() => {
          document.body.addEventListener("keyup", closeModalOnBodyClick);
        }, 100);
        // Inline lightbox: open to a requested slide (avoid timing/rAF races that can land on slide 0).
        if (Number.isFinite(openIndex) && carousel.children && carousel.children.length) {
          // Treat openIndex as a logical index (especially important for endless mode where DOM reorders).
          // Use the shared "restore after layout" helper (double rAF) to avoid first-open Safari races.
          carousel._ovSnapLogical = openIndex;
          document.body.dataset.frozen = document.body.scrollTop;
          restoreFromPropAfterLayout(carousel, "_ovSnapLogical", false);
          return;
        }
        if (!skipRestore && Number.isFinite(snap)) {
          carousel._ovSnapLogical = snap;
          restoreFromPropAfterLayout(carousel, "_ovSnapLogical", false);
        }
      };
      // Overlay: prefer native shared-element transitions when available.
      withOverlayViewTransition(wrapper, carousel, openNow, false);
    }
  };
  const AUTO_HEIGHT_EPSILON = 2;
  const AUTO_HEIGHT_STABLE_MS = 200;
  const lockAutoHeight = (content, slide) => {
    if (!content || !slide) return;
    const target = getAutoHeightTarget(content, slide);
    if (!Number.isFinite(target)) return;
    content.style.height = `${target}px`;
    content._autoHeightLocked = true;
    content._autoHeightLockedSlide = slide;
    content._autoHeightLockedHeight = target;
    content._autoHeightLockUntil = performance.now() + AUTO_HEIGHT_STABLE_MS;
  };
  const clearAutoHeightLock = (content) => {
    if (!content) return;
    delete content._autoHeightLocked;
    delete content._autoHeightLockedSlide;
    delete content._autoHeightLockedHeight;
    delete content._autoHeightLockUntil;
  };
  const autoHeightObserver = new ResizeObserver((entries) => {
    window.requestAnimationFrame(() => {
      entries.forEach((e) => {
        let slide = e.target.querySelector(":scope > [aria-current]");
        if (!slide) return;
        let el = slide.closest(".n-carousel__content");
        if (!el) return;
        // If media in the active slide isn't ready, wait for it to load.
        if (!isSlideMediaReady(slide, el)) {
          return;
        }
        // Skip if there's any overlay descendant
        if (hasOverlayDescendant(el)) {
          return;
        }
        // Skip if already sliding to prevent update loops
        if (isSliding(el.parentElement)) {
          return;
        }
        const now = performance.now();
        if (
          (el._autoHeightLocked && el._autoHeightLockedSlide === slide) ||
          (el._autoHeightLockUntil && now < el._autoHeightLockUntil)
        ) {
          return;
        }
        // Prevent infinite loops by checking if height actually changed
        let currentHeight = parseFloat(getComputedStyle(el).height);
        let newHeight;
        if (isVertical(el)) {
          slide.style.height = "auto";
          newHeight = slide.scrollHeight;
          slide.style.height = "";
        } else {
          newHeight = nextSlideHeight(slide);
        }
        const roundedCurrent = Math.round(currentHeight);
        const roundedNew = Math.round(newHeight);
        if (
          Number.isFinite(el._autoHeightLast) &&
          Math.abs(roundedNew - el._autoHeightLast) <= AUTO_HEIGHT_EPSILON &&
          now - el._autoHeightLastAt < AUTO_HEIGHT_STABLE_MS
        ) {
          return;
        }
        // Only update if height actually changed (with small tolerance for subpixel differences)
        if (Math.abs(roundedCurrent - roundedNew) > AUTO_HEIGHT_EPSILON) {
          el._autoHeightLast = roundedNew;
          el._autoHeightLastAt = now;
          el._autoHeightLockUntil = now + AUTO_HEIGHT_STABLE_MS;
          el.parentNode.style.removeProperty("--height");
          if (isVertical(el)) {
            el.style.height = `${roundedNew}px`;
            updateCarousel(el);
          } else {
            el.style.height = "";
            el.style.height = `${roundedNew}px`;
            updateCarousel(el, true);
          }
        }
      });
    });
  });
  const updateSubpixels = (el) => {
    if (!isSliding(el.parentNode)) {
      // Round down the padding, because sub pixel padding + scrolling is a problem
      let carousel = el;
      carousel.style.padding = ""; // Subpixel peeking fix
      carousel.style.removeProperty("--peek-int");
      carousel.style.padding = isVertical(carousel)
        ? `${parseInt(getComputedStyle(carousel).paddingBlockStart)}px 0`
        : `0 ${parseInt(getComputedStyle(carousel).paddingInlineStart)}px`;
      if (carousel.style.padding === "0px") {
        carousel.style.padding = "";
      } else {
        // For Safari, which doesn't support inline end padding in a scrollable container
        carousel.style.setProperty(
          "--peek-int",
          isVertical(carousel)
            ? `${parseInt(
                getComputedStyle(carousel).paddingBlockStart
              )}px 0 0 0`
            : `0 ${parseInt(
                getComputedStyle(carousel).paddingInlineStart
              )}px 0 0`
        );
      }
      window.requestAnimationFrame(() => {
        if (isVertical(el)) {
          carousel.style.setProperty(
            "--subpixel-compensation",
            Math.ceil(carousel.getBoundingClientRect().height) -
              carousel.getBoundingClientRect().height
          );
        } else {
          carousel.style.setProperty(
            "--subpixel-compensation",
            Math.ceil(carousel.getBoundingClientRect().width) -
              carousel.getBoundingClientRect().width
          );
        }
        let offset = getIndexReal(carousel);
        const activeSlide = carousel.children[offset];
        if (carousel.firstElementChild) {
          if (isEndless(carousel) && activeSlide && !isRTL(carousel)) {
            scrollTo(
              carousel,
              isVertical(carousel) ? 0 : activeSlide.offsetLeft,
              isVertical(carousel) ? verticalScrollTarget(carousel, activeSlide) : 0
            );
          } else {
            scrollTo(
              carousel,
              offset * ceilingWidth(carousel.firstElementChild),
              offset * ceilingHeight(carousel.firstElementChild)
            );
          }
        }
      });
    }
  };
  const isSlideMediaReady = (slide, content) => {
    if (!slide) return true;
    const imgs = slide.querySelectorAll("img");
    for (const img of imgs) {
      if (!img.complete || !img.naturalWidth) {
        watchMedia(img, content);
        return false;
      }
    }
    const videos = slide.querySelectorAll("video");
    for (const video of videos) {
      if (video.readyState < 1) {
        watchMedia(video, content, "loadedmetadata");
        return false;
      }
    }
    const iframes = slide.querySelectorAll("iframe");
    for (const frame of iframes) {
      if (!frame.dataset.nuiLoaded) {
        watchMedia(frame, content);
        return false;
      }
    }
    return true;
  };
  const watchMedia = (media, content, eventName = "load") => {
    if (!media || media.dataset?.nuiWatch) return;
    if (media.dataset) media.dataset.nuiWatch = "true";
    const onReady = () => {
      if (media.dataset) media.dataset.nuiWatch = "";
      if (media.tagName === "IFRAME") {
        media.dataset.nuiLoaded = "true";
      }
      if (content) {
        clearAutoHeightLock(content);
        content._autoHeightLockUntil = performance.now() + AUTO_HEIGHT_STABLE_MS;
        updateCarousel(content, true);
      }
    };
    media.addEventListener(eventName, onReady, { once: true });
  };
  const observersOn = (el) => {
    window.requestAnimationFrame(() => {
      // Always clear sliding lock when (re)enabling observers.
      // Important: we may early-return below when an overlay descendant exists, but we must still
      // clear data-sliding; otherwise the carousel can remain unclickable (pointer-events: none).
      clearSliding(el.parentNode);
      // Don't enable observers on parent carousel if there's ANY overlay carousel descendant
      // Overlay carousels need to remain interactive
      const overlayDescendant = hasOverlayDescendant(el);
      if (overlayDescendant) {
        // Skip observer setup for parent when overlay descendant exists anywhere
        return;
      }
      if (el.scroll_x && el.scroll_y) {
        scrollTo(el, el.scroll_x, el.scroll_y);
      }
      // Skip auto-height observer setup in fullscreen/overlay mode
      if (!isModal(el.parentNode) && !isFullScreen()) {
        if (
          el.parentNode.matches(
            ".n-carousel--vertical.n-carousel--controls-outside.n-carousel--auto-height"
          )
        ) {
          height_minus_index.observe(el.parentNode);
        } else {
          height_minus_index.unobserve(el.parentNode);
        }
      }
      subpixel_observer.observe(el);
      mutation_observer.observe(el.parentNode, {
        attributes: true,
        attributeFilter: ["class"],
      });
      if (el._ncScrollEndUnbind) {
        el._ncScrollEndUnbind();
      }
      el._ncScrollEndUnbind = bindScrollEnd(el, scrollEndAction);
      if (!("onscrollend" in window) && isEndless(el)) {
        // Fix for browsers without native scrollend losing parts of the edge slide
        const activeSlide = el.children[getIndexReal(el)];
        if (activeSlide && !isRTL(el)) {
          scrollTo(
            el,
            isVertical(el) ? 0 : activeSlide.offsetLeft,
            isVertical(el) ? verticalScrollTarget(el, activeSlide) : 0
          );
        }
      }
    });
  };
  const observersOff = (el) => {
    height_minus_index.unobserve(el.parentNode);
    subpixel_observer.unobserve(el);
    el.observerStarted = true;
    clearHorizontalProgrammaticScroll(el);
    if (el._ncScrollEndUnbind) {
      el._ncScrollEndUnbind();
      el._ncScrollEndUnbind = null;
    }
  };
  const updateObserver = (el) => {
    // Skip if there's any overlay descendant
    if (hasOverlayDescendant(el)) {
      return;
    }
    observersOff(el);
    const doUpdate = (el) => {
      updateSubpixels(el);
      window.requestAnimationFrame(() => {
        const active = el.querySelector(":scope > [aria-current]");
        if (!active) {
          observersOn(el);
          return;
        }
        const now = performance.now();
        if (isAutoHeight(el)) {
          observersOn(el);
          return;
        }
        const currentHeight = active.scrollHeight;
        const previousHeight = parseFloat(
          getComputedStyle(el).getPropertyValue("--height")
        );
        if (
          !Number.isFinite(previousHeight) ||
          Math.abs(currentHeight - previousHeight) > AUTO_HEIGHT_EPSILON
        ) {
          el.parentNode.style.setProperty("--height", `${currentHeight}px`);
        }
        observersOn(el);
      });
    };
    doUpdate(el);
    el.querySelectorAll(".n-carousel__content").forEach((el) => doUpdate(el));
  };
  const subpixel_observer = new ResizeObserver((entries) => {
    window.requestAnimationFrame(() => {
      entries.forEach((e) => {
        let el = e.target;
        if (!!el.observerStarted) {
          el.observerStarted = false;
          return;
        }
        updateObserver(el);
      });
    });
  });
  const syncAutoSlide = (el, content) => {
    if (!el || !content) return;
    clearTimeout(content.nCarouselTimeout);
    content.nCarouselTimeout = null;
    if (el.matches(".n-carousel--auto-slide")) {
      const auto_delay =
        (parseFloat(el.dataset.interval) * 1000 || default_interval) +
        (parseFloat(el.dataset.duration) * 1000 || default_duration);
      const carouselTimeout = () => {
        if (isElementInViewport(content)) {
          slideNext(content);
        }
        content.nCarouselTimeout = setTimeout(carouselTimeout, auto_delay);
      };
      content.nCarouselTimeout = setTimeout(
        carouselTimeout,
        parseFloat(el.dataset.interval) * 1000 || default_interval
      );
      if (!content._ncAutoSlideBound) {
        content._ncAutoSlideBound = true;
        content.addEventListener("pointerenter", () =>
          clearTimeout(content.nCarouselTimeout)
        );
      }
    }
  };
  const mutation_observer = new MutationObserver((mutations) => {
    for (let mutation of mutations) {
      if (
        mutation.target &&
        !mutation.target.nextSlideInstant &&
        !mutation.target.toggleModal
      ) {
        let carousel = mutation.target.querySelector(
          ":scope > .n-carousel__content"
        );
        // Skip if there's any overlay descendant
        if (carousel && !hasOverlayDescendant(carousel)) {
          const wrapper = mutation.target;
          const activeSlide =
            carousel.querySelector(":scope > [aria-current]") ||
            carousel.children[0];
          const activeIndex = activeSlide
            ? Array.prototype.indexOf.call(carousel.children, activeSlide)
            : 0;
          updateObserver(carousel);
          if (isAutoHeight(carousel)) {
            autoHeightObserver.observe(carousel);
            clearAutoHeightLock(carousel);
            lockAutoHeight(carousel, activeSlide);
          } else {
            autoHeightObserver.unobserve(carousel);
            clearAutoHeightLock(carousel);
            carousel.style.height = "";
          }
          syncAutoSlide(wrapper, carousel);
          syncEndlessOrder(carousel, activeSlide, activeIndex);
          if (activeSlide) {
            const prevSnap = carousel.style.scrollSnapType;
            carousel.style.scrollSnapType = "none";
            if (isVertical(carousel)) {
              carousel.scrollLeft = 0;
              carousel.scrollTop = verticalScrollTarget(carousel, activeSlide);
            } else if (isRTL(carousel)) {
              carousel.scrollTop = 0;
              scrollTo(carousel, ceilingWidth(activeSlide) * activeIndex, 0);
            } else {
              carousel.scrollTop = 0;
              carousel.scrollLeft = activeSlide.offsetLeft;
            }
            carousel.style.scrollSnapType = prevSnap;
          }
          updateCarousel(carousel, true);
        }
        delete mutation.target.toggleModal;
      }
    }
  });
  const setIndexWidth = (el) => {
    let index = el.querySelector(":scope > .n-carousel__index");
    if (index && !isSliding(el)) {
      el.style.removeProperty("--height-minus-index");
      index.style.position = "absolute";
      el.style.setProperty("--height-minus-index", `${el.offsetHeight}px`);
      el.style.setProperty(
        "--index-width",
        getComputedStyle(el.querySelector(":scope > .n-carousel__index")).width
      );
      index.style.position = "";
    }
  };
  const height_minus_index = new ResizeObserver((entries) => {
    // Limit outside index height to carousel height
    window.requestAnimationFrame(() => {
      // Observing the carousel wrapper
      entries.forEach((e) => {
        let el = e.target;
        setIndexWidth(el);
      });
    });
  });
  const tuneLightboxSlideImagePriority = (wrapper, content) => {
    if (!wrapper?.matches(".n-carousel--lightbox") || !content) return;
    const inlineHidden =
      wrapper.classList.contains("n-carousel--inline") &&
      !wrapper.classList.contains("n-carousel--overlay");
    content.querySelectorAll(":scope > li img").forEach((img, index) => {
      if (inlineHidden || index > 0) {
        img.setAttribute("fetchpriority", "low");
        if (!img.hasAttribute("loading")) {
          img.setAttribute("loading", "lazy");
        }
      } else {
        img.setAttribute("fetchpriority", "high");
        img.removeAttribute("loading");
      }
    });
  };
  const init = (host = document) => {
    host.querySelectorAll(".n-carousel:not([data-ready])").forEach((el) => {
      const previous = getControl(el, ".n-carousel__previous");
      const next = getControl(el, ".n-carousel__next");
      const index = getControl(el, ".n-carousel__index");
      const close_modal = getControl(el, ".n-carousel__close");
      const full_screen = getControl(el, ".n-carousel__full-screen");
      const content = el.querySelector(":scope > .n-carousel__content");
      if (!content) {
        return;
      }
      if (!!previous) {
        previous.onclick = slidePreviousEvent;
      }
      if (!!next) {
        next.onclick = slideNextEvent;
      }
      if (!!index) {
        index.onclick = slideIndexEvent;
      }
      enableLightboxClickToOpen(el, content, !!close_modal);
      if (!!close_modal) {
        close_modal.onclick = (e) => {
          let wrapper = getCarousel(e.target);
          if (
            wrapper.classList.contains("n-carousel--overlay")
          ) {
            closeModal(e.target);
          } else {
            openModal(e.target);
          }
        };
      }
      // Safari fires fullscreen events on `document` inconsistently.
      // Install a single global handler, independent of presence of a fullscreen button.
      if (!window.__nCarouselFsHandler) {
        window.__nCarouselFsLast = null;
        window.__nCarouselFsHandler = () => {
          const enteringFullscreen = isFullScreen();
          const fsEl = fullscreenWrapper();
          const wrapper = (enteringFullscreen ? fsEl : window.__nCarouselFsLast) || fsEl;
          if (enteringFullscreen) window.__nCarouselFsLast = wrapper;
          if (!wrapper || !wrapper.classList || !wrapper.classList.contains("n-carousel")) {
            if (!enteringFullscreen) window.__nCarouselFsLast = null;
            return;
          }
          const carousel = wrapper.querySelector(":scope > .n-carousel__content");
          if (!carousel) {
            if (!enteringFullscreen) window.__nCarouselFsLast = null;
            return;
          }
          // Fullscreen wrappers must stay clickable - clear any sliding locks immediately.
          // (This also keeps tests deterministic when they force data-sliding.)
          clearSlidingLocks(wrapper);
          // Avoid the common "Esc exits fullscreen then also closes overlay" double-action.
          if (wrapper.classList.contains("n-carousel--overlay") && !enteringFullscreen) {
            wrapper._suppressOverlayEscapeUntil =
              performance.now() + OVERLAY_GESTURE_DEBOUNCE_MS;
          }
          // Restore using the current snapshot; wait for layout settle.
          if (enteringFullscreen && carousel._fsSnapLogical === undefined) {
            snapToProp(carousel, "_fsSnapLogical");
          }
          restoreFromPropAfterLayout(carousel, "_fsSnapLogical", !enteringFullscreen);
          if (!enteringFullscreen) window.__nCarouselFsLast = null;
        };
        // Use capture so we also receive events dispatched on wrappers (tests / Safari quirks).
        document.addEventListener("fullscreenchange", window.__nCarouselFsHandler, true);
        document.addEventListener("webkitfullscreenchange", window.__nCarouselFsHandler, true);
      }
      // Also listen on the wrapper itself: our test fullscreen stub dispatches fullscreenchange on the
      // element, and some browsers can differ in where they dispatch it.
      if (!el._ncFsListener) {
        el._ncFsListener = true;
        el.addEventListener("fullscreenchange", window.__nCarouselFsHandler);
        el.addEventListener("webkitfullscreenchange", window.__nCarouselFsHandler);
      }
      if (!!full_screen) {
        full_screen.onclick = (e) => {
          toggleFullScreen(e.target);
        };
      }
      el.addEventListener("keydown", carouselKeys);
      el.addEventListener("keyup", (e) => {
        if (e.key === "Escape") {
          let el = e.target;
          if (!el.closest(".n-carousel--overlay")) {
            let overlay = document.querySelector(".n-carousel--overlay");
            if (overlay) {
              let overlayContent = overlay.querySelector(":scope > .n-carousel__content");
              if (overlayContent) {
                e.__nCarouselHandledEscape = true;
                e.stopPropagation();
                closeModal(overlayContent);
              }
            }
            return;
          }
          if (el) {
            e.__nCarouselHandledEscape = true;
            e.stopPropagation();
            closeModal(el);
          }
        }
      });
      updateSubpixels(content);
      content.observerStarted = true;
      let hashed_slide = false;
      if (location.hash && location.hash.length > 1) {
        try {
          hashed_slide = content.querySelector(":scope > " + location.hash);
        } catch (e) {
          // Invalid selector, ignore
        }
      }
      if (hashed_slide) {
        if (el.classList.contains("n-carousel--inline")) {
          // This open is followed by an explicit jump to the hashed slide below.
          openModal(content, true);
        }
        let index = Array.prototype.indexOf.call(
          hashed_slide.parentNode.children,
          hashed_slide
        );
        if (isVertical(content)) {
          content.dataset.y = index;
        } else {
          content.dataset.x = index;
        }
        // slideTo(content, index); // This slides to the wrong slide
        window.nCarouselNav = [content, location.hash];
      }
      // Skip auto-height setup in fullscreen/overlay mode
      if (!isModal(el) && !isFullScreen()) {
        if (el.matches(".n-carousel--vertical.n-carousel--auto-height")) {
          content.style.height = "";
          content.style.height = getComputedStyle(content).height;
          el.dataset.ready = true;
          content.scrollTop = 0; // Should be a different value if the initial active slide is other than the first one (unless updateCarousel() takes care of it)
        }
        if (isAutoHeight(el)) {
          // Auto has a specified height which needs update on resize
          autoHeightObserver.observe(content);
        }
      }
      window.requestAnimationFrame(() => {
        observersOn(content);
        if (
          el.parentNode.matches(
            ".n-carousel--vertical.n-carousel--controls-outside.n-carousel--auto-height"
          )
        ) {
          setIndexWidth(el);
        }
        updateCarousel(content);
        el.dataset.ready = true;
        syncAutoSlide(el, content);
        el.dataset.platform = navigator.platform; // iPhone doesn't support full screen, Windows scroll works differently
      });
      content.nCarouselUpdate = updateCarousel;
      if (el.matches(".n-carousel--lightbox")) {
        tuneLightboxSlideImagePriority(el, content);
        let loaded = (img) => {
          img.closest("picture").dataset.loaded = true;
        };
        content.querySelectorAll("picture img").forEach((el) => {
          if (el.complete) {
            loaded(el);
          } else {
            el.addEventListener("load", (e) => {
              loaded(e.target);
            });
          }
        });
      }
    });
  };
  window.nCarouselInit = init;
  window.addEventListener("popstate", hashNavigation);
  if (!window.__nuiAutoHeightResize) {
    window.__nuiAutoHeightResize = true;
    window.addEventListener("resize", () => {
      document
        .querySelectorAll(".n-carousel--auto-height > .n-carousel__content")
        .forEach((content) => {
          clearAutoHeightLock(content);
          updateCarousel(content, true);
        });
    });
  }
  const doInit = () => {
    typeof nui !== "undefined" && typeof nui.registerComponent === "function"
      ? nui.registerComponent("n-carousel", init)
      : init();
  };
  if (document.readyState !== "loading") {
    doInit();
  } else {
    document.addEventListener("DOMContentLoaded", doInit);
  }
})();


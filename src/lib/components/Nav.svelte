<script lang="ts">
	import { getMenuItems } from '$lib/constants/menu';
	import { currentPage } from '$lib/stores/navigation';
	import { einzelnutzerId } from '$lib/stores/appMode';
	import Icon from './Icon.svelte';

	const menuItems = $derived(getMenuItems($einzelnutzerId !== null));
</script>

<aside class="bg-base-100 border-base-300 bottom-0 py-2 fixed w-full border-t">
	<nav class="gap-2 flex flex-row items-center justify-center">
		{#each menuItems as item (item.page)}
			{@const isActive = item.page === $currentPage.currentPage}
			<button
				class="gap-0.5 duration-sbb ease-sbb w-20 rounded-2xl py-1.5 flex flex-col items-center transition-all active:scale-90 {isActive
					? 'bg-primary/10 text-primary'
					: 'text-neutral hover:bg-base-200'}"
				onclick={item.action}
				aria-label={item.label()}
				aria-current={isActive ? 'page' : undefined}
			>
				<Icon
					icon={item.icon}
					size={22}
					class="duration-sbb ease-sbb transition-transform {isActive ? 'scale-110' : ''}"
				/>
				<span class="text-xs font-medium">{item.label()}</span>
			</button>
		{/each}
	</nav>
</aside>

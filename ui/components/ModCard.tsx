// ui/components/modcard/ModeCard.tsx
import React from "react";

interface ModeCardProps {
  name: string;
  thumbnail: string;
  selected: boolean;
  onClick: () => void;
}

export class ModeCard extends React.PureComponent<ModeCardProps> {
  render() {
    const { name, thumbnail, onClick, selected } = this.props;

    return (
      <div
        onClick={onClick}
        className={`
          rounded-xl shadow-xl flex flex-col overflow-hidden
          w-[260px] cursor-pointer select-none
          border bg-[#1c1b22]/85 transition
          ${
            selected
              ? "border-blue-400"
              : "border-[#3a3a45] hover:border-blue-500"
          }
        `}
      >
        <div className="h-[200px] bg-[#222127] flex items-center justify-center p-2">
          <img
            src={thumbnail}
            alt={name}
            className="max-h-full max-w-full object-contain rounded-md"
            draggable={false}
          />
        </div>

        <div className="py-3 text-center font-semibold text-white text-[17px] border-t border-[#3a3a45]">
          {name}
        </div>
      </div>
    );
  }
}
